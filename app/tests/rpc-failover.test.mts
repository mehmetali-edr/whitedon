// Reads fall back to the public RPC when the configured provider is down; writes are never sent twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { downReason, failoverFetch, methodsOf } from "../lib/rpcFailover.ts";

const P = "https://primary.example/?api-key=SECRET", F = "https://fallback.example";
const body = (method: string) => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] });
const ok = (result: unknown = 1) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 });

function rig(primary: () => Response | Promise<Response>, o: { now?: () => number; timeoutMs?: number } = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const fx = failoverFetch({
    primary: P, fallback: F, timeoutMs: o.timeoutMs ?? 50, cooldownMs: 30_000, now: o.now, log: (m) => logs.push(m),
    fetchImpl: async (u, init) => {
      calls.push(String(u) === P ? "P" : "F");
      if (String(u) === P) {
        if (init?.signal?.aborted) throw new Error("aborted");
        return await new Promise<Response>((res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(new Error("aborted")));
          Promise.resolve(primary()).then(res, rej);
        });
      }
      return ok("from fallback");
    },
  });
  return { fx, calls, logs };
}
const read = (fx: ReturnType<typeof rig>["fx"], m = "getProgramAccounts") => fx.fetch(P, { method: "POST", body: body(m) }).then((r) => r.json());

test("methods and down answers are recognised", () => {
  assert.deepEqual(methodsOf(body("getSlot")), ["getSlot"]);
  assert.deepEqual(methodsOf(JSON.stringify([{ method: "a" }, { method: "b" }])), ["a", "b"]);
  assert.deepEqual(methodsOf("not json"), []);
  assert.equal(downReason(500, "Internal server error"), "HTTP 500");
  assert.equal(downReason(429, ""), "HTTP 429");
  assert.equal(downReason(200, JSON.stringify({ error: { code: -32005, message: "IMAX backend unavailable" } })), "RPC error -32005");
  assert.equal(downReason(200, JSON.stringify({ result: 5 })), null);
  // a request error (bad params, failed simulation) is a real answer, not an outage
  assert.equal(downReason(200, JSON.stringify({ error: { code: -32602, message: "Invalid params" } })), null);
  assert.equal(downReason(200, JSON.stringify({ error: { code: -32002, message: "Transaction simulation failed" } })), null);
});

test("a healthy primary answers; the fallback is not touched", async () => {
  const { fx, calls } = rig(() => ok(7));
  assert.equal((await read(fx)).result, 7);
  assert.deepEqual(calls, ["P"]);
  assert.equal(fx.degraded(), false);
});

test("today's Helius failure (HTTP 500 on getProgramAccounts) is read from the fallback", async () => {
  const { fx, calls } = rig(() => new Response("Internal server error", { status: 500 }));
  assert.equal((await read(fx)).result, "from fallback");
  assert.deepEqual(calls, ["P", "F"]);
  assert.equal(fx.degraded(), true);
});

test("a JSON-RPC 'backend unavailable' error inside HTTP 200 is also an outage", async () => {
  const { fx, calls } = rig(() => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32005, message: "IMAX backend unavailable" } }), { status: 200 }));
  assert.equal((await read(fx, "getAccountInfo")).result, "from fallback");
  assert.deepEqual(calls, ["P", "F"]);
});

test("a slow primary times out and the read goes to the fallback", async () => {
  const { fx, calls } = rig(() => new Promise<Response>(() => {}), { timeoutMs: 20 });
  assert.equal((await read(fx)).result, "from fallback");
  assert.deepEqual(calls, ["P", "F"]);
});

test("during the cooldown reads skip the dead primary; after it the primary is tried again", async () => {
  let t = 1000;
  const { fx, calls, logs } = rig(() => new Response("", { status: 503 }), { now: () => t });
  await read(fx);
  await read(fx);
  await read(fx);
  assert.deepEqual(calls, ["P", "F", "F", "F"]);
  assert.equal(logs.length, 1, "one log line per outage, not per request");
  t += 31_000;
  await read(fx);
  assert.deepEqual(calls.slice(4), ["P", "F"]);
});

test("a write that timed out is not sent again (it may have reached the primary)", async () => {
  const { fx, calls } = rig(() => new Promise<Response>(() => {}), { timeoutMs: 20 });
  await assert.rejects(fx.fetch(P, { method: "POST", body: body("sendTransaction") }), /did not answer/);
  assert.deepEqual(calls, ["P"]);
});

test("a write the primary refused outright (HTTP 503) goes to the fallback once", async () => {
  const { fx, calls } = rig(() => new Response("", { status: 503 }));
  await fx.fetch(P, { method: "POST", body: body("sendTransaction") });
  assert.deepEqual(calls, ["P", "F"]);
  // writes never skip the primary because of a cooldown
  await fx.fetch(P, { method: "POST", body: body("sendTransaction") });
  assert.deepEqual(calls, ["P", "F", "P", "F"]);
});

test("a simulation error from a healthy primary is returned as it is", async () => {
  const sim = { jsonrpc: "2.0", id: 1, error: { code: -32002, message: "Transaction simulation failed" } };
  const { fx, calls } = rig(() => new Response(JSON.stringify(sim), { status: 200 }));
  assert.deepEqual(await (await fx.fetch(P, { method: "POST", body: body("sendTransaction") })).json(), sim);
  assert.deepEqual(calls, ["P"]);
});

test("no fallback configured (or the same URL): plain fetch, errors come back unchanged", async () => {
  const calls: string[] = [];
  const fx = failoverFetch({ primary: F, fallback: F, fetchImpl: async (u) => { calls.push(String(u)); return new Response("", { status: 500 }); } });
  assert.equal((await fx.fetch(F, { method: "POST", body: body("getSlot") })).status, 500);
  assert.deepEqual(calls, [F]);
});

test("the provider URL (and its API key) is never logged", async () => {
  const { fx, logs } = rig(() => new Response("", { status: 500 }));
  await read(fx);
  assert.ok(logs.length);
  for (const l of logs) assert.ok(!l.includes("SECRET") && !l.includes("primary.example"), l);
});

test("the public fallback gets a few heavy reads at a time, and a 429 is retried after a pause", async () => {
  let inFlight = 0, most = 0, n429 = 2;
  const waits: number[] = [];
  const fx = failoverFetch({
    primary: P, fallback: F, cooldownMs: 30_000, fallbackConcurrency: 2, retryDelaysMs: [5, 10], sleep: async (ms) => { waits.push(ms); },
    fetchImpl: async (u) => {
      if (String(u) === P) return new Response("", { status: 500 });
      inFlight++; most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      if (n429-- > 0) return new Response("Too many requests", { status: 429 });
      return ok("from fallback");
    },
  });
  const rs = await Promise.all(Array.from({ length: 13 }, () => read(fx)));
  assert.ok(rs.every((r) => r.result === "from fallback"));
  assert.ok(most <= 2, "at most 2 at once, was " + most);
  assert.ok(waits.length >= 2);
});

test("recentlyDown stays true after the cooldown, so the server keeps serving its last snapshot", async () => {
  let t = 0;
  const { fx } = rig(() => new Response("", { status: 500 }), { now: () => t });
  assert.equal(fx.recentlyDown(600_000), false);
  await read(fx);
  t = 40_000;
  assert.equal(fx.degraded(), false);
  assert.equal(fx.recentlyDown(600_000), true);
  t = 700_000;
  assert.equal(fx.recentlyDown(600_000), false);
});

test("public-only reads wait for Retry-After and do not retry writes", async () => {
  const waits: number[] = [];
  let calls = 0;
  const fx = failoverFetch({
    primary: F, fallback: F, publicPrimary: true,
    sleep: async ms => { waits.push(ms); },
    fetchImpl: async () => ++calls === 2 ? ok(77) : new Response("", {status: 429, headers: {"Retry-After": "10"}}),
  });
  assert.equal((await read(fx, "getProgramAccounts")).result, 77);
  const r = await fx.fetch(F, {method: "POST", body: body("sendTransaction")});
  assert.equal(r.status, 429);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [10000]);
});

test("public reads surface persistent throttling after the bounded retries", async () => {
  let calls = 0;
  const fx = failoverFetch({
    primary: F, publicPrimary: true, retryDelaysMs: [1], sleep: async () => {},
    fetchImpl: async () => { calls++; return new Response("", {status: 429}); },
  });
  await assert.rejects(read(fx, "getProgramAccounts"), /429/);
  assert.equal(calls, 2);
});

test("a throttled read gives up once its total wait would pass maxWaitMs, instead of 3 long Retry-After pauses", async () => {
  let t = 0, calls = 0;
  const waits: number[] = [];
  const fx = failoverFetch({
    primary: F, publicPrimary: true, maxWaitMs: 12_000, now: () => t,
    sleep: async (ms) => { waits.push(ms); t += ms; },
    fetchImpl: async () => { calls++; return new Response("", { status: 429, headers: { "Retry-After": "10" } }); },
  });
  await assert.rejects(read(fx, "getProgramAccounts"), /429/);
  assert.deepEqual(waits, [10_000], "one 10 s pause fits in 12 s, a second one does not");
  assert.equal(calls, 2);
});

test("a read pausing after a 429 gives its slot to the next read", async () => {
  let first = true;
  const order: string[] = [];
  let release!: () => void;
  const paused = new Promise<void>((r) => (release = r));
  const fx = failoverFetch({
    primary: F, publicPrimary: true, fallbackConcurrency: 1, retryDelaysMs: [1],
    sleep: async () => { order.push("A sleeps"); await paused; },
    fetchImpl: async (_u, init) => {
      const m = methodsOf(init?.body)[0];
      if (m === "getProgramAccounts" && first) { first = false; return new Response("", { status: 429 }); }
      order.push(m + " served");
      if (m === "getAccountInfo") release();
      return ok(m);
    },
  });
  const a = read(fx, "getProgramAccounts");
  await new Promise((r) => setTimeout(r, 0));
  const b = read(fx, "getAccountInfo");
  assert.equal((await b).result, "getAccountInfo");
  assert.equal((await a).result, "getProgramAccounts");
  assert.deepEqual(order, ["A sleeps", "getAccountInfo served", "getProgramAccounts served"]);
});

test("a read waiting in line stops when its caller aborts, and when its time in line runs out", async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const fx = failoverFetch({
    primary: F, publicPrimary: true, fallbackConcurrency: 1, maxWaitMs: 30,
    fetchImpl: async () => { await gate; return ok(1); },
  });
  const busy = read(fx);
  const ctrl = new AbortController();
  const aborted = fx.fetch(F, { method: "POST", body: body("getAccountInfo"), signal: ctrl.signal });
  ctrl.abort(new Error("caller left"));
  await assert.rejects(aborted, /caller left/);
  await assert.rejects(read(fx), /busy/);
  open();
  assert.equal((await busy).result, 1);
  assert.equal((await read(fx)).result, 1, "the slots are all given back");
});
