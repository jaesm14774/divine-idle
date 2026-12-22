// End-to-end test on this machine only: the Worker runs in Miniflare (the same workerd runtime wrangler dev
// uses) with a local SQLite D1, fully offline, plus the headless Godot verifier. Needs GODOT_BIN.
// Nothing talks to a Cloudflare account.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const here = dirname(fileURLToPath(import.meta.url));
const serverDir = join(here, "..");
const godotDir = join(serverDir, "..", "godot");
const GODOT = process.env.GODOT_BIN;
const PORT = 18787;
const API = `http://127.0.0.1:${PORT}`;
const KEY = "local-dev-verifier-key";
const persist = mkdtempSync(join(tmpdir(), "divine-idle-d1-"));
let mf;

async function call(method, path, { token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function makeRecord(mode, rng, day) {
  const r = spawnSync(GODOT, ["--headless", "--path", godotDir, "--script", "res://tests/make_ranked_record.gd", "--", `--mode=${mode}`, `--rng=${rng}`, `--day=${day}`], { encoding: "utf8", maxBuffer: 1 << 26 });
  const line = (r.stdout ?? "").split("\n").find((l) => l.startsWith("RECORD_JSON "));
  assert.ok(line, `record tool failed: ${r.stderr}`);
  return JSON.parse(line.slice("RECORD_JSON ".length));
}

function runVerifier() {
  const r = spawnSync(GODOT, ["--headless", "--path", godotDir, "--script", "res://server/verify.gd", "--", `--api=${API}`, `--key=${KEY}`, "--once"], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, `verifier failed: ${r.stdout}\n${r.stderr}`);
  assert.doesNotMatch(r.stdout + r.stderr, /SCRIPT ERROR|Parse Error/);
}

before(async () => {
  assert.ok(GODOT, "set GODOT_BIN to a Godot 4.8 binary");
  // Fresh checkouts need Godot's class cache before scripts with class_name can run headless.
  spawnSync(GODOT, ["--headless", "--path", godotDir, "--import"], { stdio: "ignore" });
  // workerd resolves modules under the working directory, so build inside the server folder.
  const out = join(serverDir, ".test-build", "worker.mjs");
  await build({ entryPoints: [join(serverDir, "src", "index.ts")], bundle: true, format: "esm", platform: "neutral", outfile: out, logLevel: "error" });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: out,
    rootPath: serverDir,
    compatibilityDate: "2025-09-01",
    d1Databases: ["DB"],
    bindings: { VERIFIER_KEY: KEY },
    d1Persist: join(persist, "d1"),
    cf: false,
    host: "127.0.0.1",
    port: PORT,
  }));
  await mf.ready;
  // Apply migrations in order, one statement at a time.
  const db = await mf.getD1Database("DB");
  const migDir = join(serverDir, "migrations");
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(migDir, f), "utf8").replace(/--[^\n]*/g, "");
    for (const stmt of sql.split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(stmt).run();
  }
});

after(async () => {
  await mf?.dispose();
  rmSync(persist, { recursive: true, force: true });
  rmSync(join(serverDir, ".test-build"), { recursive: true, force: true });
});

test("cloud save: revisions and conflicts", async () => {
  const { body: acct } = await call("POST", "/v1/account");
  const t = acct.token;
  assert.equal((await call("GET", "/v1/save", { token: t })).body.revision, 0);
  assert.equal((await call("PUT", "/v1/save", { token: t, body: { base_revision: 0, save: { version: 11, gold: 1 } } })).body.revision, 1);
  // A second device still on revision 0 is told the save moved on.
  const clash = await call("PUT", "/v1/save", { token: t, body: { base_revision: 0, save: { version: 11, gold: 2 } } });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.revision, 1);
  assert.equal((await call("PUT", "/v1/save", { token: t, body: { base_revision: 1, save: { version: 10 } } })).status, 400);
  assert.equal((await call("GET", "/v1/save")).status, 401);
});

test("ranked: honest results count, forged ones do not", async () => {
  const { body: acct } = await call("POST", "/v1/account");
  const t = acct.token;

  // Honest tower and arena runs.
  const honest = {};
  for (const mode of ["tower", "arena"]) {
    const { status, body: match } = await call("POST", "/v1/match", { token: t, body: { mode } });
    assert.equal(status, 201);
    const { save, record } = makeRecord(mode, match.rng, match.day);
    const cur = (await call("GET", "/v1/save", { token: t })).body.revision;
    assert.equal((await call("PUT", "/v1/save", { token: t, body: { base_revision: cur, save } })).status, 200);
    const sub = await call("POST", `/v1/match/${match.match_id}/result`, { token: t, body: { record } });
    assert.equal(sub.status, 202, JSON.stringify(sub.body));
    honest[mode] = { id: match.match_id, won: record.result.won };
    assert.equal((await call("POST", `/v1/match/${match.match_id}/result`, { token: t, body: { record } })).status, 409, "a match can be submitted once");
  }

  // Pumped heroes that are not in the cloud save are refused before verification.
  {
    const { body: match } = await call("POST", "/v1/match", { token: t, body: { mode: "tower" } });
    const { record } = makeRecord("tower", match.rng, match.day);
    for (const h of Object.values(record.state.heroes)) h.level = 400;
    const sub = await call("POST", `/v1/match/${match.match_id}/result`, { token: t, body: { record } });
    assert.equal(sub.status, 422);
    assert.ok(sub.body.fields.includes("heroes"));
  }
  // A record played with another seed is refused.
  {
    const { body: match } = await call("POST", "/v1/match", { token: t, body: { mode: "tower" } });
    const { record } = makeRecord("tower", (match.rng + 1) >>> 0, match.day);
    assert.equal((await call("POST", `/v1/match/${match.match_id}/result`, { token: t, body: { record } })).status, 422);
  }
  // An edited result passes the cheap checks but the verifier's re-run rejects it.
  let liedId;
  {
    const { body: match } = await call("POST", "/v1/match", { token: t, body: { mode: "tower" } });
    const { record } = makeRecord("tower", match.rng, match.day);
    record.result.digest = "0".repeat(64);
    record.result.won = true;
    assert.equal((await call("POST", `/v1/match/${match.match_id}/result`, { token: t, body: { record } })).status, 202);
    liedId = match.match_id;
  }

  runVerifier();

  assert.equal((await call("GET", "/v1/save", { token: t })).body.check, "ok", "an honest save passes the plausibility check");
  const tower = (await call("GET", `/v1/match/${honest.tower.id}`, { token: t })).body;
  assert.equal(tower.status, "verified");
  assert.equal(tower.score, honest.tower.won ? 13 : 0, "tower score is the floor reached (best 12 -> 13)");
  const arena = (await call("GET", `/v1/match/${honest.arena.id}`, { token: t })).body;
  assert.equal(arena.status, "verified");
  const lie = (await call("GET", `/v1/match/${liedId}`, { token: t })).body;
  assert.equal(lie.status, "rejected");
  assert.match(lie.reason, /does not match/);

  const board = (await call("GET", "/v1/leaderboard/arena")).body.entries;
  const mine = board.find((e) => e.account_id === acct.account_id);
  assert.equal(mine.score, honest.arena.won ? 1018 : 990, "arena rating comes from the verifier");
});

test("cloud save checks: an edited save closes ranked play", async () => {
  const { body: acct } = await call("POST", "/v1/account");
  const t = acct.token;
  const { body: match } = await call("POST", "/v1/match", { token: t, body: { mode: "tower" } });
  const { save } = makeRecord("tower", match.rng, match.day);
  assert.equal((await call("PUT", "/v1/save", { token: t, body: { base_revision: 0, save } })).status, 200);
  // Five minutes of real time cannot turn into a trillion gold.
  const pumped = { ...save, gold: 1e12 };
  assert.equal((await call("PUT", "/v1/save", { token: t, body: { base_revision: 1, save: pumped } })).status, 200);
  runVerifier();
  const now = (await call("GET", "/v1/save", { token: t })).body;
  assert.equal(now.check, "flagged");
  // The player keeps their save, but ranked is closed to this account.
  assert.equal(now.save.gold, 1e12);
  assert.equal((await call("POST", "/v1/match", { token: t, body: { mode: "tower" } })).status, 403);
});

test("game client: account, save conflict, ranked tower through the real Cloud client", async () => {
  const r = spawnSync(GODOT, ["--headless", "--path", godotDir, "--script", "res://tests/cloud_e2e.gd", "--", `--api=${API}`], { encoding: "utf8", timeout: 120000, maxBuffer: 1 << 26 });
  const line = (r.stdout ?? "").split("\n").find((l) => l.startsWith("E2E_JSON "));
  assert.ok(line, `client run failed: ${r.stdout}\n${r.stderr}`);
  const out = JSON.parse(line.slice("E2E_JSON ".length));
  assert.deepEqual(out.problems, []);
  assert.equal(out.submit, 202);
  runVerifier();
  const m = (await call("GET", `/v1/match/${out.match_id}`, { token: out.token })).body;
  assert.equal(m.status, "verified", JSON.stringify(m));
  assert.equal((await call("GET", "/v1/save", { token: out.token })).body.check, "ok");
});

test("verifier endpoints need the verifier key", async () => {
  assert.equal((await call("GET", "/internal/jobs")).status, 401);
  assert.equal((await call("GET", "/internal/jobs", { token: "wrong" })).status, 401);
});
