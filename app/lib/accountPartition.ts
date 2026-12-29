// One getProgramAccounts snapshot split by account type. Pure, so it is unit-tested.
// One account that cannot be read (bad bytes, or a number too big for JavaScript such as a crafted
// u64 campaign id above 2^53) is left out with a warning: it never breaks the rest. Optional types
// are left out with a warning; the zakat ledger read is "unknown" (null) when it fails, never an empty list.
export type RawAccount<K> = { pubkey: K; account: { data: Buffer } };
export type AccountCoder = { accountDiscriminator(name: string): Buffer; decode(name: string, data: Buffer): unknown };
export type Row<K> = { publicKey: K; account: unknown };

export function partition<K>(raw: readonly RawAccount<K>[], coder: AccountCoder, warn: (m: string) => void = () => {}) {
  // strict: a bad row fails the whole read (the zakat ledgers, where a missing row would read as "nothing spent")
  const all = (name: string, strict = false): Row<K>[] => {
    const prefix = coder.accountDiscriminator(name);
    return raw.flatMap(({ pubkey, account }) => {
      if (!account.data.subarray(0, prefix.length).equals(prefix)) return [];
      // Donation receipts from before v2 are one byte shorter (no kind): pad them.
      const data = name === "donation" ? Buffer.concat([account.data, Buffer.alloc(1)]) : account.data;
      try {
        const decoded = coder.decode(name, data);
        const big = tooBig(decoded);
        if (big) {
          if (strict) throw new Error(`${name} ${String(pubkey)}: ${big} is too large to read safely`);
          warn(`left out ${name} ${String(pubkey)}: ${big} is too large to read safely`);
          return [];
        }
        return [{ publicKey: pubkey, account: decoded }];
      } catch (e) {
        if (strict) throw e;
        if (name !== "donation") warn(`left out ${name} ${String(pubkey)}: ${(e as Error).message}`);
        return [];
      }
    });
  };
  const tolerant = <T,>(f: () => T, none: T): T => {
    try { return f(); } catch (e) { warn(`left out: ${(e as Error).message}`); return none; }
  };
  return {
    all,
    /** An optional (later-version) type: absent or unreadable gives []. */
    optional: (name: string, present: boolean) => (present ? tolerant(() => all(name), []) : []),
    /** One account of a type at a known address, or null when absent or unreadable. */
    one: (name: string, is: (k: K) => boolean) => tolerant(() => all(name).find((r) => is(r.publicKey))?.account ?? null, null),
    /** The zakat ledgers: null when the read fails (unknown), [] only when the type does not exist. */
    ledgers: (name: string, present: boolean): Row<K>[] | null => {
      if (!present) return [];
      try { return all(name, true); } catch (e) { warn(`ledgers unknown: ${(e as Error).message}`); return null; }
    },
  };
}

/** The first integer field (BN-like) above Number.MAX_SAFE_INTEGER, by name, or null. Nested objects are checked too. */
export function tooBig(v: unknown, path = ""): string | null {
  if (!v || typeof v !== "object") return null;
  const bn = v as { bitLength?: () => number; isNeg?: () => boolean };
  if (typeof bn.bitLength === "function" && typeof (v as { toNumber?: unknown }).toNumber === "function") return bn.bitLength() > 53 ? path || "a number" : null;
  if (Buffer.isBuffer(v) || ArrayBuffer.isView(v)) return null;
  for (const [k, x] of Object.entries(v)) {
    if (x && typeof x === "object" && typeof (x as { toBase58?: unknown }).toBase58 === "function") continue; // public keys
    const hit = tooBig(x, path ? `${path}.${k}` : k);
    if (hit) return hit;
  }
  return null;
}
