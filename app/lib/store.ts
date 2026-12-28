// Persistent key-value storage behind one small interface.
// - Upstash Redis (REST) when UPSTASH_REDIS_REST_URL + _TOKEN (or the Vercel Marketplace names
//   KV_REST_API_URL + KV_REST_API_TOKEN) are set: the hosted demo keeps its state
// - otherwise JSON files in app/.data (local dev; git-ignored). On Vercel without Upstash the
//   files go to /tmp, which only lives as long as one server instance (labelled "temporary").
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { queued } from "./keyQueue";
import { unwrapTtl, wrapTtl } from "./storeTtl";

export interface Store {
  get<T>(key: string): Promise<T | null>;
  /** ttlSecs: the key expires that many seconds after this save (only the guest-demo keys use it). */
  set<T>(key: string, value: T, ttlSecs?: number): Promise<void>;
  kind: "upstash" | "file" | "temporary";
  /** a lock shared by every server instance (Upstash only); returns the release, or null if busy */
  tryLock?(key: string, ms: number): Promise<(() => Promise<void>) | null>;
}

const DATA_DIR = process.env.VERCEL ? "/tmp/whitedon-store" : path.resolve(process.cwd(), ".data", "store");
const safe = (k: string) => k.replace(/[^a-zA-Z0-9_.-]/g, "_");

const fileStore: Store = {
  kind: process.env.VERCEL ? "temporary" : "file",
  async get<T>(key: string) {
    try {
      return unwrapTtl<T>(JSON.parse(fs.readFileSync(path.join(DATA_DIR, safe(key) + ".json"), "utf8")), Math.floor(Date.now() / 1000));
    } catch {
      return null;
    }
  },
  async set<T>(key: string, value: T, ttlSecs?: number) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const f = path.join(DATA_DIR, safe(key) + ".json");
    fs.writeFileSync(f + ".tmp", JSON.stringify(wrapTtl(value, ttlSecs, Math.floor(Date.now() / 1000)), null, 2));
    fs.renameSync(f + ".tmp", f);
  },
};

function upstash(url: string, token: string): Store {
  const call = async (cmd: unknown[]) => {
    const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(cmd), cache: "no-store" });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error("Storage error: " + (j.error ?? r.status));
    return j.result;
  };
  return {
    kind: "upstash",
    async get<T>(key: string) {
      const v = await call(["GET", "whitedon-sol:" + key]);
      return v == null ? null : (JSON.parse(v) as T);
    },
    async set<T>(key: string, value: T, ttlSecs?: number) {
      await call(["SET", "whitedon-sol:" + key, JSON.stringify(value), ...(ttlSecs ? ["EX", ttlSecs] : [])]);
    },
    async tryLock(key: string, ms: number) {
      const k = "whitedon-sol:lock:" + key, me = Math.random().toString(36).slice(2);
      if ((await call(["SET", k, me, "NX", "PX", ms])) !== "OK") return null;
      // release only our own lock (it may have expired and been taken by another writer)
      return async () => { await call(["EVAL", "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end", 1, k, me]).catch(() => {}); };
    },
  };
}

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
export const store: Store = REDIS_URL && REDIS_TOKEN ? upstash(REDIS_URL, REDIS_TOKEN) : fileStore;

/**
 * Runs f alone for this key: one queue per key inside this server (lib/keyQueue), and with Upstash a
 * lock that every instance honours, so two saves at the same moment cannot overwrite each other.
 */
export async function withKeyLock<T>(key: string, f: () => Promise<T>): Promise<T> {
  return queued(key, async () => {
    let release: (() => Promise<void>) | null = null;
    if (store.tryLock) {
      for (let i = 0; i < 60 && !(release = await store.tryLock(key, 8000)); i++) await new Promise((r) => setTimeout(r, 100 + Math.random() * 100));
      if (!release) throw new Error("Another save is still running. Try again in a moment.");
    }
    try { return await f(); } finally { await release?.(); }
  });
}

/** Read-modify-write, under the key lock: concurrent updates are applied one after the other. */
export async function update<T>(key: string, init: T, f: (v: T) => T | void, ttlSecs?: number): Promise<T> {
  return withKeyLock(key, async () => {
    const cur = (await store.get<T>(key)) ?? init;
    const next = (f(cur) ?? cur) as T;
    await store.set(key, next, ttlSecs);
    return next;
  });
}
