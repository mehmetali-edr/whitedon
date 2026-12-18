// Persistent key-value storage behind one small interface.
// - Upstash Redis (REST) when UPSTASH_REDIS_REST_URL + _TOKEN (or the Vercel Marketplace names
//   KV_REST_API_URL + KV_REST_API_TOKEN) are set: the hosted demo keeps its state
// - otherwise JSON files in app/.data (local dev; git-ignored). On Vercel without Upstash the
//   files go to /tmp, which only lives as long as one server instance (labelled "temporary").
import "server-only";
import fs from "node:fs";
import path from "node:path";

export interface Store {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  kind: "upstash" | "file" | "temporary";
}

const DATA_DIR = process.env.VERCEL ? "/tmp/whitedon-store" : path.resolve(process.cwd(), ".data", "store");
const safe = (k: string) => k.replace(/[^a-zA-Z0-9_.-]/g, "_");

const fileStore: Store = {
  kind: process.env.VERCEL ? "temporary" : "file",
  async get<T>(key: string) {
    try {
      return JSON.parse(fs.readFileSync(path.join(DATA_DIR, safe(key) + ".json"), "utf8")) as T;
    } catch {
      return null;
    }
  },
  async set<T>(key: string, value: T) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const f = path.join(DATA_DIR, safe(key) + ".json");
    fs.writeFileSync(f + ".tmp", JSON.stringify(value, null, 2));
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
    async set<T>(key: string, value: T) {
      await call(["SET", "whitedon-sol:" + key, JSON.stringify(value)]);
    },
  };
}

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
export const store: Store = REDIS_URL && REDIS_TOKEN ? upstash(REDIS_URL, REDIS_TOKEN) : fileStore;

/** Read-modify-write helper (single writer in a demo; fine for testnet). */
export async function update<T>(key: string, init: T, f: (v: T) => T | void): Promise<T> {
  const cur = (await store.get<T>(key)) ?? init;
  const next = (f(cur) ?? cur) as T;
  await store.set(key, next);
  return next;
}
