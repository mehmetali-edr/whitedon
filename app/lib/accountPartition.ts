// One getProgramAccounts snapshot split by account type. Pure, so it is unit-tested.
// Main types must decode (a bad one fails the read, as before); optional types are left out with a
// warning; the zakat ledger read is "unknown" (null) when it fails, never an empty list.
export type RawAccount<K> = { pubkey: K; account: { data: Buffer } };
export type AccountCoder = { accountDiscriminator(name: string): Buffer; decode(name: string, data: Buffer): unknown };
export type Row<K> = { publicKey: K; account: unknown };

export function partition<K>(raw: readonly RawAccount<K>[], coder: AccountCoder, warn: (m: string) => void = () => {}) {
  const all = (name: string): Row<K>[] => {
    const prefix = coder.accountDiscriminator(name);
    return raw.flatMap(({ pubkey, account }) => {
      if (!account.data.subarray(0, prefix.length).equals(prefix)) return [];
      // Donation receipts from before v2 are one byte shorter (no kind): pad them.
      const data = name === "donation" ? Buffer.concat([account.data, Buffer.alloc(1)]) : account.data;
      try {
        return [{ publicKey: pubkey, account: coder.decode(name, data) }];
      } catch (e) {
        if (name === "donation") return [];
        throw e;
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
      try { return all(name); } catch (e) { warn(`ledgers unknown: ${(e as Error).message}`); return null; }
    },
  };
}
