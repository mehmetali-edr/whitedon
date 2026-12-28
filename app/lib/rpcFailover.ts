// A fetch for web3.js Connection that reads from a second RPC when the first one is down.
//
// Reads (getProgramAccounts, getAccountInfo, …) go to the primary RPC. When it answers with
// HTTP 5xx or 429, a JSON-RPC "node unavailable" error, or does not answer in time, the same
// request is sent to the fallback, and the primary is skipped for a short cooldown, so every
// request does not wait on a dead provider.
//
// Writes (sendTransaction) are never retried after a timeout or a network error: the primary may
// have taken them. They move to the fallback only when the primary refused them outright
// (5xx, 429 or "unavailable"), which means it did not take them. A signed transaction is also
// idempotent by its signature, so the network can never run it twice.
//
// The RPC addresses are never logged: a provider URL can carry an API key.

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** JSON-RPC errors that mean the node or its backend is down, not that the request is wrong. */
const DOWN_CODES = new Set([-32005, -32603]);
const WRITES = new Set(["sendTransaction", "requestAirdrop"]);

/** The JSON-RPC methods in a request body (one, or a batch). Unknown body: []. */
export function methodsOf(body: unknown): string[] {
  if (typeof body !== "string") return [];
  try {
    const j: unknown = JSON.parse(body);
    const list = Array.isArray(j) ? j : [j];
    return list.flatMap((x) => (x && typeof x === "object" && typeof (x as { method?: unknown }).method === "string" ? [(x as { method: string }).method] : []));
  } catch {
    return [];
  }
}

/** Why an answer means "the provider is down", or null if it is a real answer. */
export function downReason(status: number, text: string): string | null {
  if (status === 429) return "HTTP 429";
  if (status >= 500) return "HTTP " + status;
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return status >= 200 && status < 300 ? "not JSON" : null;
  }
  for (const x of Array.isArray(j) ? j : [j]) {
    const err = x && typeof x === "object" ? (x as { error?: { code?: unknown; message?: unknown } }).error : undefined;
    if (!err) continue;
    if (typeof err.code === "number" && DOWN_CODES.has(err.code)) return "RPC error " + err.code;
    if (typeof err.message === "string" && /backend unavailable|node is unhealthy/i.test(err.message)) return "RPC unavailable";
  }
  return null;
}

export type Failover = {
  fetch: typeof fetch;
  /** True while reads are sent straight to the fallback. */
  degraded(): boolean;
  /** True if the primary failed within the last `ms`. */
  recentlyDown(ms: number): boolean;
};

export function failoverFetch(o: {
  primary: string;
  fallback?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  cooldownMs?: number;
  now?: () => number;
  log?: (msg: string) => void;
  /** Requests in flight to the fallback at once (the public RPC limits heavy calls). */
  fallbackConcurrency?: number;
  /** Waits before retrying a fallback answer of HTTP 429, in ms. */
  retryDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
}): Failover {
  const f: FetchLike = o.fetchImpl ?? ((i, init) => fetch(i, init));
  const timeoutMs = o.timeoutMs ?? 10_000;
  const cooldownMs = o.cooldownMs ?? 30_000;
  const now = o.now ?? Date.now;
  const fallback = o.fallback && o.fallback !== o.primary ? o.fallback : undefined;
  let downUntil = 0;
  let lastDown = -Infinity;
  const limit = Math.max(1, o.fallbackConcurrency ?? 2);
  const delays = o.retryDelaysMs ?? [1000, 2000, 4000];
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let active = 0;
  const waiting: (() => void)[] = [];

  /** The fallback, a few requests at a time, retried after a pause when it answers 429. */
  async function viaFallback(url: string, init?: RequestInit): Promise<Response> {
    if (active >= limit) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      for (let i = 0; ; i++) {
        const r = await f(url, init);
        if (r.status !== 429 || i >= delays.length || init?.signal?.aborted) return r;
        await sleep(delays[i]);
      }
    } finally {
      active--;
      waiting.shift()?.();
    }
  }

  const markDown = (why: string) => {
    if (now() >= downUntil) o.log?.(`Primary Solana RPC failed (${why}); reading from the fallback RPC for ${Math.round(cooldownMs / 1000)} s.`);
    downUntil = now() + cooldownMs;
    lastDown = now();
  };

  async function tryPrimary(init?: RequestInit): Promise<{ res: Response } | { down: string; timedOut: boolean }> {
    const ctrl = new AbortController();
    const outer = init?.signal;
    if (outer?.aborted) ctrl.abort();
    outer?.addEventListener("abort", () => ctrl.abort(), { once: true });
    let timedOut = false;
    const t = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
    try {
      const r = await f(o.primary, { ...init, signal: ctrl.signal });
      const text = await r.text();
      const why = downReason(r.status, text);
      if (why) return { down: why, timedOut: false };
      return { res: new Response(text, { status: r.status, statusText: r.statusText, headers: r.headers }) };
    } catch (e) {
      if (outer?.aborted) throw e; // the caller gave up: not the provider's fault
      return { down: timedOut ? "timeout" : "network error", timedOut: true };
    } finally {
      clearTimeout(t);
    }
  }

  return {
    degraded: () => !!fallback && now() < downUntil,
    recentlyDown: (ms) => !!fallback && now() - lastDown < ms,
    fetch: (async (_input: string | URL | Request, init?: RequestInit) => {
      if (!fallback) return f(o.primary, init);
      const methods = methodsOf(init?.body);
      const write = !methods.length || methods.some((m) => WRITES.has(m));
      if (!write && now() < downUntil) return viaFallback(fallback, init);
      const r = await tryPrimary(init);
      if ("res" in r) return r.res;
      // a write that may have reached the primary (timeout, dropped connection) is not sent again
      if (write && r.timedOut) throw new Error(`Solana RPC did not answer (${r.down}). Check the transaction before trying again.`);
      markDown(r.down);
      return viaFallback(fallback, init);
    }) as typeof fetch,
  };
}
