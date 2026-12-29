// Names for the demo-mode keys in the public audit log. The demo cast (charity, field worker,
// independent signer, community signer, supplier, witness, giver) are test keys the server derives
// from its org key, so in demo runs the server plays every role, the independent signer included.
// The log says so next to each of those keys instead of showing a bare address.

const ROLE: Record<string, string> = {
  charity: "demo test charity",
  field: "demo field signer",
  independent: "demo independent signer (test role, server-held)",
  community: "demo community signer",
  supplier: "demo supplier",
  witness: "demo delivery witness",
  giver: "demo giver",
  others: "demo other givers",
};

/** address → "demo-<role> · <what it is>", for the keys of the demo cast. */
export function demoKeyNames(cast: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(cast).map(([role, addr]) => [addr, `demo-${role} · ${ROLE[role] ?? "demo test key"}`]));
}

/** Replaces bare demo-cast addresses in log entries with their names; everything else stays as it is. */
export function nameDemoKeys<T extends { keys: string[] }>(entries: T[], names: Record<string, string>): T[] {
  return entries.map((e) => ({ ...e, keys: e.keys.map((k) => names[k] ?? k) }));
}
