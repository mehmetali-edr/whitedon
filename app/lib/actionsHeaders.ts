// CORS and version headers that Solana Actions (Blinks) clients expect. Devnet chain id.
export const ACTIONS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "Content-Type": "application/json",
};
export const actionsJson = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: ACTIONS_HEADERS });
