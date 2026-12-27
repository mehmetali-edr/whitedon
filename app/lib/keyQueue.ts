// One queue per key inside this server process: f runs alone for its key, in arrival order.
// (lib/store adds a lock every server instance honours on top of this; kept here, free of server
// code, so the ordering itself is unit-tested.)
const queues = new Map<string, Promise<unknown>>();
export async function queued<T>(key: string, f: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(f);
  queues.set(key, next);
  try { return await next; } finally { if (queues.get(key) === next) queues.delete(key); }
}
