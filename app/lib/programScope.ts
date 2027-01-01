// Zakat records are kept per program. Previews share the live store, so a preview that points at a
// test program (NEXT_PUBLIC_PROGRAM_ID) keeps its zakat records under their own prefix and can never
// change what the live site shows. The live program keeps its keys exactly as before (no prefix).
import cfg from "./chain-config.json";

export const programScope = (id: string | undefined, live: string = cfg.programId) => (!id || id === live ? "" : "prog-" + id.slice(0, 8) + ":");
export const ZAKAT_SCOPE = programScope(process.env.NEXT_PUBLIC_PROGRAM_ID);
