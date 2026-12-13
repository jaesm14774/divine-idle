// The generated service worker (scripts/sw-plugin.mjs), run against in-memory stand-ins for the browser's caches and network.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS build script without type declarations
import { serviceWorker } from "../scripts/sw-plugin.mjs";

const files = ["index.html", "manifest.webmanifest", "assets/index-abc.js", "assets/index-abc.css", "assets/three-x.js", "assets/heroes/h_wukong.webp", "assets/bg/c1.webp"];
const bytes = (f: string) => Buffer.from(`v1:${f}`);

class Res { constructor(public body: string, public ok = true, public type = "basic") {} clone() { return new Res(this.body, this.ok, this.type); } }
function setup(src: string) {
  const stores = new Map<string, Map<string, Res>>();
  const open = (n: string) => { if (!stores.has(n)) stores.set(n, new Map()); return stores.get(n)!; };
  const key = (r: unknown) => new URL(typeof r === "string" ? r : (r as { url: string }).url, "https://game.test/").href;
  let online = true; const fetched: string[] = [];
  const fetchFn = async (r: unknown) => { const k = key(r); fetched.push(k); if (!online) throw new TypeError("offline"); return new Res(`net:${k}`); };
  const cache = (n: string) => ({
    match: async (r: unknown) => open(n).get(key(r)),
    put: async (r: unknown, res: Res) => { open(n).set(key(r), res); },
    addAll: async (list: string[]) => { for (const u of list) open(n).set(key(u), await fetchFn(u)); },
  });
  const listeners: Record<string, (e: unknown) => void> = {};
  const caches = {
    open: async (n: string) => cache(n),
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
    match: async (r: unknown, o?: { cacheName?: string }) => (o?.cacheName ? open(o.cacheName).get(key(r)) : undefined),
  };
  const self = { addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  runInNewContext(src, { self, caches, fetch: fetchFn, location: new URL("https://game.test/"), URL, Promise, console });
  const wait = async (t: string, extra: object = {}) => {
    let p: Promise<unknown> | undefined; let r: Promise<unknown> | undefined;
    listeners[t]!({ ...extra, waitUntil: (x: Promise<unknown>) => { p = x; }, respondWith: (x: Promise<unknown>) => { r = x; } });
    await p; return r ? await r : undefined;
  };
  const get = (path: string, mode = "no-cors") => wait("fetch", { request: { method: "GET", url: new URL(path, "https://game.test/").href, mode } }) as Promise<Res | undefined>;
  return { stores, fetched, wait, get, setOnline: (v: boolean) => { online = v; } };
}

describe("offline cache service worker", () => {
  const src: string = serviceWorker(files, bytes);

  it("precaches the page, the hashed JS / CSS and the manifest, but not the art", async () => {
    const sw = setup(src);
    await sw.wait("install");
    const shell = [...sw.stores.entries()].find(([n]) => n.startsWith("shell-"))![1];
    expect([...shell.keys()].sort()).toEqual(["https://game.test/", ...["assets/index-abc.css", "assets/index-abc.js", "assets/three-x.js", "manifest.webmanifest"].map((f) => `https://game.test/${f}`)]);
  });

  it("keeps art after the first view and opens offline", async () => {
    const sw = setup(src);
    await sw.wait("install"); await sw.wait("activate");
    await sw.get("assets/heroes/h_wukong.webp");
    sw.setOnline(false);
    expect((await sw.get("assets/heroes/h_wukong.webp"))?.body).toContain("h_wukong.webp");
    expect((await sw.get("assets/index-abc.js"))?.body).toContain("index-abc.js");
    expect((await sw.get("/", "navigate"))?.body).toBe("net:https://game.test/");
  });

  it("starts a fresh art cache when any picture changes, and the old one is dropped", async () => {
    const changed: string = serviceWorker(files, (f: string) => (f.endsWith("h_wukong.webp") ? Buffer.from("new art") : bytes(f)));
    const artName = (s: string): string => /ART = "(art-[0-9a-f]+)"/.exec(s)![1]!;
    expect(artName(changed)).not.toBe(artName(src));
    const sw = setup(changed);
    sw.stores.set(artName(src), new Map());
    await sw.wait("install"); await sw.wait("activate");
    expect([...sw.stores.keys()].some((k) => k === artName(src))).toBe(false);
  });
});
