// Divine Idle API (Cloudflare Worker + D1). Plumbing only: accounts, cloud saves, ranked match tickets,
// a verification queue and leaderboards. It holds no battle or balance rules: ranked results are re-run by
// the headless Godot verifier (godot/server/verify.gd), and its outcome, score and rating are what we store.

export interface Env {
  DB: D1Database;
  VERIFIER_KEY: string;
}

const RANKED_MODES = ["tower", "world_boss", "arena"] as const;
const SAVE_MAX_BYTES = 256 * 1024;
const SAVES_KEPT = 5;
const MATCH_TTL_MS = 30 * 60 * 1000;
const VERIFY_CLAIM_MS = 2 * 60 * 1000;
const OPEN_MATCHES_MAX = 10;
const REJECTS_BEFORE_BAN = 5;
const RECORD_MAX_BYTES = 512 * 1024;
// Parts of the save a battle starts from. A ranked record must start from the latest cloud save.
const BATTLE_KEYS = ["heroes", "team", "formation", "tactic", "equipped", "gear", "pets", "activePet", "mounts", "prestige", "tower", "maxCleared"];

type Json = Record<string, unknown>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const fail = (status: number, error: string) => json({ error }, status);

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomU32(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

// Same day boundary as SaveManager.day_key (UTC days since epoch).
const dayKey = (ms: number) => Math.floor(ms / 86400000);

// Stable JSON with sorted keys, so two saves compare equal however their keys were ordered.
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Json;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

async function readJson(req: Request, maxBytes: number): Promise<Json | null> {
  const text = await req.text();
  if (text.length > maxBytes) throw new RangeError("too large");
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
  } catch {
    return null;
  }
}

async function accountOf(req: Request, env: Env): Promise<{ id: string; ranked_banned: number } | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  return env.DB.prepare("SELECT id, ranked_banned FROM accounts WHERE token_hash = ?").bind(await sha256(token)).first();
}

async function latestSave(env: Env, accountId: string): Promise<{ revision: number; body: string; check_status: string } | null> {
  return env.DB.prepare("SELECT revision, body, check_status FROM saves WHERE account_id = ? ORDER BY revision DESC LIMIT 1").bind(accountId).first();
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const now = Date.now();

  // ---- verifier (internal) ----
  if (path.startsWith("/internal/")) {
    if (req.headers.get("authorization") !== `Bearer ${env.VERIFIER_KEY}`) return fail(401, "verifier key required");
    if (path === "/internal/jobs" && req.method === "GET") {
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? 20)));
      const rows = await env.DB.prepare(
        `SELECT m.id, m.mode, m.day, m.record, COALESCE(r.arena, 1000) AS rating FROM matches m
         LEFT JOIN ratings r ON r.account_id = m.account_id
         WHERE m.status = 'pending' OR (m.status = 'verifying' AND m.claimed_at < ?)
         ORDER BY m.created_at LIMIT ?`,
      ).bind(now - VERIFY_CLAIM_MS, limit).all<{ id: string; mode: string; day: number; record: string; rating: number }>();
      const jobs = rows.results;
      if (jobs.length) {
        await env.DB.batch(jobs.map((j) => env.DB.prepare("UPDATE matches SET status = 'verifying', claimed_at = ? WHERE id = ?").bind(now, j.id)));
      }
      // Cloud-save plausibility checks: each new revision against the one before it.
      const saves = await env.DB.prepare(
        `SELECT s.account_id, s.revision, s.body, s.created_at, p.body AS prev_body, p.created_at AS prev_at FROM saves s
         LEFT JOIN saves p ON p.account_id = s.account_id AND p.revision = s.revision - 1
         WHERE s.check_status = 'pending' OR (s.check_status = 'verifying' AND s.claimed_at < ?)
         ORDER BY s.created_at LIMIT ?`,
      ).bind(now - VERIFY_CLAIM_MS, limit).all<{ account_id: string; revision: number; body: string; created_at: number; prev_body: string | null; prev_at: number | null }>();
      if (saves.results.length) {
        await env.DB.batch(saves.results.map((r) => env.DB.prepare("UPDATE saves SET check_status = 'verifying', claimed_at = ? WHERE account_id = ? AND revision = ?").bind(now, r.account_id, r.revision)));
      }
      return json({
        jobs: [
          ...jobs.map((j) => ({ kind: "match", id: j.id, mode: j.mode, day: j.day, rating: j.rating, record: JSON.parse(j.record) })),
          ...saves.results.map((r) => ({
            kind: "save",
            id: `save:${r.account_id}:${r.revision}`,
            next: JSON.parse(r.body),
            prev: r.prev_body ? JSON.parse(r.prev_body) : null,
            elapsed_ms: r.prev_at ? r.created_at - r.prev_at : 0,
          })),
        ],
      });
    }
    if (path === "/internal/results" && req.method === "POST") {
      const body = await readJson(req, 1024 * 1024);
      const results = (body?.results as Json[] | undefined) ?? [];
      let applied = 0;
      for (const r of results) {
        const id = String(r.id ?? "");
        const sv = id.match(/^save:(a_[0-9a-f]+):(\d+)$/);
        if (sv) {
          const row = await env.DB.prepare("SELECT check_status FROM saves WHERE account_id = ? AND revision = ?").bind(sv[1], Number(sv[2])).first<{ check_status: string }>();
          if (!row || row.check_status !== "verifying") continue;
          applied++;
          if (r.ok === true) {
            await env.DB.prepare("UPDATE saves SET check_status = 'ok' WHERE account_id = ? AND revision = ?").bind(sv[1], Number(sv[2])).run();
          } else {
            await env.DB.batch([
              env.DB.prepare("UPDATE saves SET check_status = 'flagged', check_reason = ? WHERE account_id = ? AND revision = ?").bind(String(r.reason ?? "flagged").slice(0, 500), sv[1], Number(sv[2])),
              env.DB.prepare("UPDATE accounts SET save_flags = save_flags + 1, ranked_banned = 1 WHERE id = ?").bind(sv[1]),
            ]);
          }
          continue;
        }
        const m = await env.DB.prepare("SELECT account_id, mode, status FROM matches WHERE id = ?").bind(id).first<{ account_id: string; mode: string; status: string }>();
        if (!m || m.status !== "verifying") continue;
        applied++;
        if (r.ok !== true) {
          await env.DB.batch([
            env.DB.prepare("UPDATE matches SET status = 'rejected', reason = ? WHERE id = ?").bind(String(r.reason ?? "rejected"), id),
            env.DB.prepare(`UPDATE accounts SET rejects = rejects + 1, ranked_banned = CASE WHEN rejects + 1 >= ? THEN 1 ELSE ranked_banned END WHERE id = ?`).bind(REJECTS_BEFORE_BAN, m.account_id),
          ]);
          continue;
        }
        // An account whose cloud save was flagged after it queued this match gets no ranking from it.
        const owner = await env.DB.prepare("SELECT ranked_banned FROM accounts WHERE id = ?").bind(m.account_id).first<{ ranked_banned: number }>();
        if (owner?.ranked_banned) {
          await env.DB.prepare("UPDATE matches SET status = 'rejected', reason = 'ranked play is suspended for this account' WHERE id = ?").bind(id).run();
          continue;
        }
        const score = Math.trunc(Number(r.score ?? 0));
        const stmts = [env.DB.prepare("UPDATE matches SET status = 'verified', score = ? WHERE id = ?").bind(score, id)];
        if (m.mode === "arena") {
          const rating = Math.trunc(Number(r.rating_after ?? 1000));
          stmts.push(env.DB.prepare("INSERT INTO ratings (account_id, arena) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET arena = excluded.arena").bind(m.account_id, rating));
          stmts.push(env.DB.prepare("INSERT INTO leaderboard (mode, account_id, score, updated_at) VALUES ('arena', ?, ?, ?) ON CONFLICT(mode, account_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at").bind(m.account_id, rating, now));
        } else {
          // tower: highest floor, world boss: best damage. Keep the best verified score.
          stmts.push(env.DB.prepare("INSERT INTO leaderboard (mode, account_id, score, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(mode, account_id) DO UPDATE SET score = MAX(score, excluded.score), updated_at = excluded.updated_at").bind(m.mode, m.account_id, score, now));
        }
        await env.DB.batch(stmts);
      }
      return json({ applied });
    }
    return fail(404, "not found");
  }

  // ---- public ----
  if (path === "/v1/account" && req.method === "POST") {
    const token = randomHex(32);
    const id = `a_${randomHex(12)}`;
    await env.DB.prepare("INSERT INTO accounts (id, token_hash, created_at) VALUES (?, ?, ?)").bind(id, await sha256(token), now).run();
    return json({ account_id: id, token }, 201);
  }

  if (path.startsWith("/v1/leaderboard/") && req.method === "GET") {
    const mode = path.slice("/v1/leaderboard/".length);
    if (!(RANKED_MODES as readonly string[]).includes(mode)) return fail(404, "unknown mode");
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
    const rows = await env.DB.prepare("SELECT account_id, score FROM leaderboard WHERE mode = ? ORDER BY score DESC, updated_at ASC LIMIT ?").bind(mode, limit).all();
    return json({ mode, entries: rows.results });
  }

  const acct = await accountOf(req, env);
  if (!acct) return fail(401, "sign in first");

  if (path === "/v1/save" && req.method === "GET") {
    const s = await latestSave(env, acct.id);
    return json(s ? { revision: s.revision, check: s.check_status, save: JSON.parse(s.body) } : { revision: 0, check: null, save: null });
  }

  if (path === "/v1/save" && req.method === "PUT") {
    let body: Json | null;
    try {
      body = await readJson(req, SAVE_MAX_BYTES + 1024);
    } catch {
      return fail(413, "save too large");
    }
    const save = body?.save;
    if (!save || typeof save !== "object" || Array.isArray(save)) return fail(400, "save must be an object");
    if (Number((save as Json).version) !== 11) return fail(400, "unsupported save version");
    const text = JSON.stringify(save);
    if (text.length > SAVE_MAX_BYTES) return fail(413, "save too large");
    const cur = await latestSave(env, acct.id);
    const curRev = cur?.revision ?? 0;
    if (Number(body?.base_revision ?? -1) !== curRev) return json({ error: "save changed on another device", revision: curRev }, 409);
    const rev = curRev + 1;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO saves (account_id, revision, body, created_at) VALUES (?, ?, ?, ?)").bind(acct.id, rev, text, now),
      env.DB.prepare("DELETE FROM saves WHERE account_id = ? AND revision <= ?").bind(acct.id, rev - SAVES_KEPT),
    ]);
    return json({ revision: rev });
  }

  if (path === "/v1/match" && req.method === "POST") {
    if (acct.ranked_banned) return fail(403, "ranked play is suspended for this account");
    const body = await readJson(req, 4096);
    const mode = String(body?.mode ?? "");
    if (!(RANKED_MODES as readonly string[]).includes(mode)) return fail(400, "unknown mode");
    const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM matches WHERE account_id = ? AND status = 'open' AND expires_at > ?").bind(acct.id, now).first<{ n: number }>();
    if ((open?.n ?? 0) >= OPEN_MATCHES_MAX) return fail(429, "too many unfinished matches");
    const id = `m_${randomHex(12)}`;
    const rng = randomU32();
    const day = dayKey(now);
    await env.DB.prepare("INSERT INTO matches (id, account_id, mode, rng, day, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, acct.id, mode, rng, day, now, now + MATCH_TTL_MS).run();
    return json({ match_id: id, mode, rng, day, expires_at: now + MATCH_TTL_MS }, 201);
  }

  const m = path.match(/^\/v1\/match\/(m_[0-9a-f]+)(\/result)?$/);
  if (m) {
    const row = await env.DB.prepare("SELECT * FROM matches WHERE id = ? AND account_id = ?").bind(m[1], acct.id).first<Json>();
    if (!row) return fail(404, "no such match");
    if (!m[2] && req.method === "GET") {
      return json({ match_id: row.id, mode: row.mode, status: row.status, score: row.score, reason: row.reason });
    }
    if (m[2] && req.method === "POST") {
      if (row.status !== "open") return fail(409, "result already submitted");
      if (Number(row.expires_at) < now) return fail(410, "match expired");
      let body: Json | null;
      try {
        body = await readJson(req, RECORD_MAX_BYTES);
      } catch {
        return fail(413, "record too large");
      }
      const record = body?.record as Json | undefined;
      if (!record || typeof record !== "object") return fail(400, "record required");
      if (Number(record.rng) !== Number(row.rng)) return fail(422, "record was not played with this match's seed");
      const save = await latestSave(env, acct.id);
      if (!save) return fail(422, "upload your save before ranked play");
      if (save.check_status === "flagged") return fail(403, "ranked play is suspended for this account");
      const saved = JSON.parse(save.body) as Json;
      const st = (record.state ?? {}) as Json;
      const differs = BATTLE_KEYS.filter((k) => canonical(st[k]) !== canonical(saved[k]));
      if (differs.length) return json({ error: "team differs from your cloud save; upload your save and try again", fields: differs }, 422);
      await env.DB.prepare("UPDATE matches SET status = 'pending', record = ? WHERE id = ?").bind(JSON.stringify(record), row.id).run();
      return json({ match_id: row.id, status: "pending" }, 202);
    }
  }

  return fail(404, "not found");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env);
    } catch (e) {
      console.error(e);
      return fail(500, "server error");
    }
  },
};
