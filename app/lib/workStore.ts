// Key prefix for the records of the guest-checkout and share-link work. Vercel previews share the
// live Upstash store, so everything this work writes sits under its own prefix and never mixes with
// live data. Previews use "dubai-preview:"; a production demo should set GUEST_STORE_PREFIX=dubai-demo:.

/**
 * The prefix to use. Only "dubai-…:" or "guest-…:" names are accepted, so a typo can never point this
 * work at the live data's own keys; anything else stops the server with a clear error.
 */
export function workPrefixFrom(v: string | undefined): string {
  if (v === undefined || v === "") return "dubai-preview:";
  if (!/^(dubai|guest)-[a-z0-9-]{1,24}:$/.test(v)) throw new Error(`GUEST_STORE_PREFIX "${v}" is not allowed: use a name like "dubai-demo:" (dubai- or guest-, lowercase, ending in a colon).`);
  return v;
}
export const WORK_PREFIX = workPrefixFrom(process.env.GUEST_STORE_PREFIX);

/** Demo payment records and everything that points to them expire 90 days after their last change. */
export const DEMO_TTL_SECS = 90 * 24 * 3600;
/** The expiry for a key of this work, and a refusal for any other key: expiry never reaches live data. */
export function demoTtl(key: string, prefix = WORK_PREFIX): number {
  if (!key.startsWith(prefix)) throw new Error(`Refusing to set an expiry on "${key}": only ${prefix} keys expire.`);
  return DEMO_TTL_SECS;
}
