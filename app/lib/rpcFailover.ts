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
  /** Apply the same queue to reads when the public RPC is the only endpoint. */
  publicPrimary?: boolean;
  /** Waits before retrying a fallback answer of HTTP 429, in ms. */
  retryDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  /** Longest a read may spend queued and pausing after 429s, in ms. */
  maxWaitMs?: number;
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
  const maxWaitMs = o.maxWaitMs ?? 12_000;
  let active = 0;
  const waiting: (() => void)[] = [];

  const rateLimited = () => new Error("Solana RPC rate limit (429). Please try again later.");

  /** Take a slot, waiting in line at most `ms`; gives up when the caller aborts. */
  function acquire(ms: number, signal?: AbortSignal | null): Promise<void> {
    if (active < limit) {
      active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const done = (err?: Error) => {
        clearTimeout(t);
        signal?.removeEventListener("abort", onAbort);
        const i = waiting.indexOf(go);
        if (i >= 0) waiting.splice(i, 1);
        if (err) reject(err);
      };
      const go = () => {
        done();
        active++;
        resolve();
      };
      const onAbort = () => done(signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
      const t = Number.isFinite(ms) ? setTimeout(() => done(new Error("Solana RPC is busy. Please try again later.")), Math.max(0, ms)) : undefined;
      if (signal?.aborted) return onAbort();
      signal?.addEventListener("abort", onAbort, { once: true });
      waiting.push(go);
    });
  }
  function release() {
    active--;
    waiting.shift()?.();
  }

  /**
   * Limit concurrent public RPC calls and honor Retry-After on throttled calls.
   * A read spends at most maxWaitMs in line and in pauses together, so a page never waits
   * out the function's time limit; the slot is given back while it pauses.
   */
  async function queuedRequest(url: string, init?: RequestInit, write = false): Promise<Response> {
    const signal = init?.signal;
    const deadline = now() + maxWaitMs;
    await acquire(write ? Infinity : maxWaitMs, signal);
    for (let i = 0; ; i++) {
      let r: Response;
      try {
        r = await f(url, init);
      } finally {
        release();
      }
      if (r.status !== 429 || signal?.aborted) return r;
      let delay: number;
      if (write) {
        if (i >= delays.length) return r;
        delay = delays[i];
      } else {
        delay = Math.max(delays[i] ?? 0, Number(r.headers.get("retry-after")) * 1000 || 0);
        if (i >= delays.length || now() + delay > deadline) throw rateLimited();
      }
      await sleep(delay);
      signal?.throwIfAborted();
      await acquire(write ? Infinity : deadline - now(), signal);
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
      const methods = methodsOf(init?.body);
      const write = !methods.length || methods.some((m) => WRITES.has(m));
      if (!fallback) {
        if (o.publicPrimary && methods.length && methods.every((m) => m.startsWith("get"))) {
          return queuedRequest(o.primary, init);
        }
        return f(o.primary, init);
      }
      if (!write && now() < downUntil) return queuedRequest(fallback, init);
      const r = await tryPrimary(init);
      if ("res" in r) return r.res;
      // a write that may have reached the primary (timeout, dropped connection) is not sent again
      if (write && r.timedOut) throw new Error(`Solana RPC did not answer (${r.down}). Check the transaction before trying again.`);
      markDown(r.down);
      return queuedRequest(fallback, init, write);
    }) as typeof fetch,
  };
}
