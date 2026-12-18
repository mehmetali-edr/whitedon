// Optional Google Gemini provider (free tier) for the three agents.
// Used when GEMINI_API_KEY is set and ANTHROPIC_API_KEY is not. Returns null
// on any problem so callers fall back to their rule engine and the demo
// never breaks.
import "server-only";
import { z } from "zod";

// Tried in order: free-tier models are often busy (503), slow or retired (404). The lite model
// answers fastest on the free tier, so it goes first.
const MODELS = [process.env.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-flash-latest"].filter(Boolean) as string[];

export const hasGemini = () => !!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY;

export type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };

/** `prompt` may be text or parts (e.g. an attached PDF + text). `budgetMs` caps the whole call. */
export async function geminiJson<T extends z.ZodTypeAny>(system: string, prompt: string | GeminiPart[], schema: T, budgetMs = 8_000): Promise<z.infer<T> | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const jsonSchema = JSON.stringify(z.toJSONSchema(schema));
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [...(typeof prompt === "string" ? [] : prompt.filter((p) => "inline_data" in p)), { text: `${typeof prompt === "string" ? prompt : prompt.filter((p): p is { text: string } => "text" in p).map((p) => p.text).join("\n")}\n\nReply with JSON only, matching this JSON Schema:\n${jsonSchema}` }] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.3 },
  });
  // One overall budget so a busy free tier never keeps the donor waiting.
  const deadline = Date.now() + budgetMs;
  for (const model of MODELS) {
    const left = deadline - Date.now();
    if (left < 1_500) break;
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body,
        signal: AbortSignal.timeout(left),
      });
      if (!res.ok) {
        console.warn("[gemini]", model, res.status);
        if ([404, 429, 500, 503].includes(res.status)) continue;
        return null;
      }
      const data = await res.json();
      const text: string = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
      const parsed = schema.safeParse(JSON.parse(text.replace(/^```json\s*|```$/g, "")));
      if (parsed.success) return parsed.data;
      console.warn("[gemini]", model, "returned JSON that does not match the schema");
    } catch (e) {
      console.warn("[gemini]", model, "unavailable:", (e as Error).message);
    }
  }
  return null;
}
