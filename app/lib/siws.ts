// Sign in with Solana: the plain-text message a wallet signs (shared by browser and server).
// The format follows the Sign-In With Solana / EIP-4361 layout so wallets show it as a sign-in.

export type SiwsFields = { domain: string; address: string; uri: string; nonce: string; issuedAt: string; expiresAt: string };

export const SIWS_STATEMENT = "Sign in to WhiteDon. This only proves you hold this wallet; it moves no funds and costs nothing.";

export function siwsMessage(f: SiwsFields) {
  return [
    `${f.domain} wants you to sign in with your Solana account:`,
    f.address,
    "",
    SIWS_STATEMENT,
    "",
    `URI: ${f.uri}`,
    "Version: 1",
    "Chain ID: devnet",
    `Nonce: ${f.nonce}`,
    `Issued At: ${f.issuedAt}`,
    `Expiration Time: ${f.expiresAt}`,
  ].join("\n");
}

/** Reads the fields back out of a signed message; null if it is not one of ours. */
export function parseSiws(text: string): SiwsFields | null {
  const lines = text.split("\n");
  const head = lines[0]?.match(/^(.+) wants you to sign in with your Solana account:$/);
  const field = (k: string) => lines.find((l) => l.startsWith(k + ": "))?.slice(k.length + 2) ?? "";
  if (!head || lines[3] !== SIWS_STATEMENT) return null;
  const f = { domain: head[1], address: lines[1] ?? "", uri: field("URI"), nonce: field("Nonce"), issuedAt: field("Issued At"), expiresAt: field("Expiration Time") };
  if (!f.address || !f.nonce || !f.expiresAt) return null;
  return siwsMessage(f) === text ? f : null;
}

/** Roles the server found for a signed-in wallet. */
export type Roles = {
  /** Campaign ids this wallet runs (campaign authority on chain, or the verified organisation's wallet). */
  charity: number[];
  /** Campaign ids where this wallet is one of the signers on chain. */
  signer: number[];
  /** The verification desk's wallet. */
  desk: boolean;
};
export const NO_ROLES: Roles = { charity: [], signer: [], desk: false };
export const hasAnyRole = (r: Roles) => r.charity.length > 0 || r.signer.length > 0 || r.desk;
