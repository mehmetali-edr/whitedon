// Expiry for the file store (local dev), which has no expiry of its own: a value saved with a TTL is
// kept in an envelope and read back as missing once it has expired. Pure, unit-tested.
const MARK = "__whitedonExpiresAt";

export function wrapTtl<T>(value: T, ttlSecs: number | undefined, nowSec: number): unknown {
  return ttlSecs ? { [MARK]: nowSec + ttlSecs, value } : value;
}
export function unwrapTtl<T>(raw: unknown, nowSec: number): T | null {
  if (raw && typeof raw === "object" && MARK in raw) {
    const e = raw as { [MARK]: number; value: T };
    return nowSec >= e[MARK] ? null : e.value;
  }
  return raw as T;
}
