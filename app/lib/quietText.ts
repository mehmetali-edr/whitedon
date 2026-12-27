// "Give quietly": the exact text the giver's wallet signs (shared by the browser and the server).
export const quietText = (sig: string) => `WhiteDon: give quietly. Do not show my wallet or the amount of the gift in transaction ${sig} on the WhiteDon site. (The Solana record stays public.)`;
