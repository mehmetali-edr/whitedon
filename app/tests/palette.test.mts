// The old palette (brown, orange, gold and purple) was moved onto the new design's greens. This keeps it
// from coming back: any warm (orange/brown/gold) or purple colour in the site's styles, pages, components
// or libs fails, unless it is on the short list below of colours kept on purpose.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Whole files left as they are: icon art (badges, faith, signers), each badge's own tint, and the
// sample supplier invoice PDF, which stands for a supplier's own document.
const ART = new Set(["components/BadgeIcons.tsx", "components/FaithIcons.tsx", "components/SignerIcons.tsx", "lib/catalog.ts", "lib/sampleInvoice.ts"]);
// Single colours kept on purpose: amber warning and red error backgrounds, and the gold ring art on /faith.
const KEPT: Record<string, string[]> = {
  "app/globals.css": ["#d9821e", "#fff1de", "#33240f", "#fde6ea", "#3a1620"],
  "app/design-demo.css": ["rgba(255, 190, 110, 0.6)", "#ffbf6b", "#b7791f", "#e0a326"],
  "app/pay-card/pay-screen.css": ["#fff4d6", "#7a5200", "#3a2f12", "#ffd98a"],
  "app/faith/page.tsx": ["#fbe3b8", "#c2743a"],
};
const root = path.resolve(import.meta.dirname, "..");

function files(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") ? [] : files(rel);
    return /\.(css|tsx|ts)$/.test(e.name) ? [rel] : [];
  });
}

function oldHue(r: number, g: number, b: number): boolean {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (chroma < 4 || l > 0.985) return false;
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = 60 * (mx === R ? (G - B) / d + (G < B ? 6 : 0) : mx === G ? (B - R) / d + 2 : (R - G) / d + 4);
  if (h >= 240 && h <= 320) return s >= 0.2 && l >= 0.05 && l <= 0.97; // purple
  if (!(h <= 60 || h >= 340)) return false;
  // bright, saturated reds are status colours (declined, vetoed); every other warm tone, dark browns included, is the old palette
  return !((h < 12 || h >= 340) && s >= 0.5 && l >= 0.3 && l <= 0.9);
}

test("no warm or purple colour of the old palette is back", () => {
  const found: string[] = [];
  for (const f of [...files("app"), ...files("components"), ...files("lib")]) {
    if (ART.has(f)) continue;
    const text = fs.readFileSync(path.join(root, f), "utf8");
    for (const m of text.matchAll(/#([0-9a-fA-F]{6})\b|rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})[^)]*\)/g)) {
      const [r, g, b] = m[1] ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [+m[2], +m[3], +m[4]];
      if (oldHue(r, g, b) && !(KEPT[f] ?? []).includes(m[0].toLowerCase())) found.push(`${f} ${m[0]}`);
    }
  }
  assert.deepEqual(found, []);
});

test("the receipt PDF uses the new greens, not the old brown and gold", () => {
  const pdf = fs.readFileSync(path.join(root, "lib/receiptPdf.ts"), "utf8");
  for (const m of pdf.matchAll(/set(?:Fill|Text|Draw)Color\((\d+),\s*(\d+),\s*(\d+)\)/g)) assert.ok(!oldHue(+m[1], +m[2], +m[3]), m[0]);
});
