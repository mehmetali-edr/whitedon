// Optional Google Gemini provider (free tier) for the three agents.
// Used when GEMINI_API_KEY is set and ANTHROPIC_API_KEY is not. Returns null
// on any problem so callers fall back to their rule engine and the demo
// never breaks.
import "server-only";
import { z } from "zod";

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

export const hasGemini = () => !!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY;

export async function geminiJson<T extends z.ZodTypeAny>(system: string, prompt: string, schema: T): Promise<z.infer<T> | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  try {
    const jsonSchema = JSON.stringify(z.toJSONSchema(schema));
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: `${prompt}\n\nReply with JSON only, matching this JSON Schema:\n${jsonSchema}` }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.3 },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      console.warn("[gemini]", res.status, (await res.text()).slice(0, 200));
      return null;
    }
    const data = await res.json();
    const text: string = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    const parsed = schema.safeParse(JSON.parse(text.replace(/^```json\s*|```$/g, "")));
    return parsed.success ? parsed.data : null;
  } catch (e) {
    console.warn("[gemini] unavailable:", (e as Error).message);
    return null;
  }
}
