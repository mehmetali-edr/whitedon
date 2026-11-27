import idl from "./idl/whitedon.json";

/** Turns an Anchor / RPC error into one readable English sentence. */
export function programError(e: unknown): string {
  const s = String((e as Error)?.message ?? e);
  for (const err of idl.errors ?? []) if (s.includes(err.name) || s.includes(`0x${err.code.toString(16)}`)) return err.msg;
  if (/already in use/.test(s)) return "This invoice was already submitted.";
  if (/insufficient/i.test(s)) return "Not enough balance for this transaction.";
  if (/User rejected/i.test(s)) return "You cancelled the transaction in your wallet.";
  return s.split("\n")[0].slice(0, 160);
}
