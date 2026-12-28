// Key prefix for the records of the guest-checkout and share-link work. Vercel previews share the
// live Upstash store, so everything this work writes sits under its own prefix and never mixes with
// live data. Change GUEST_STORE_PREFIX only for a real launch.
export const WORK_PREFIX = process.env.GUEST_STORE_PREFIX || "dubai-preview:";
