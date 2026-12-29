// The header's side groups (logo; Start fundraising, Zakat, wallet, menu) must never get less room than
// their content, or the search box draws over them. Only the search may shrink. Measured in a browser at
// every 10 px from 320 to 2000; this test keeps the CSS rules that make that hold.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.resolve(import.meta.dirname, "../app/giving.css"), "utf8");
const navRules = [...css.matchAll(/\.giving-nav\s*\{([^}]*)\}/g)].map((m) => m[1]);

test("the header grid never squeezes the side groups below their content", () => {
  const columns = navRules.map((r) => /grid-template-columns:\s*([^;]+);/.exec(r)?.[1]).filter((c): c is string => !!c);
  assert.ok(columns.length >= 2);
  for (const c of columns) {
    const tracks = c.trim().match(/minmax\([^)]*\)|\S+/g) ?? [];
    assert.equal(tracks.length, 3, c);
    for (const side of [tracks[0], tracks[2]]) assert.match(side, /max-content/, `side track "${side}" in "${c}"`);
    assert.doesNotMatch(tracks[1], /\d+px/, `the search track "${tracks[1]}" must be able to shrink`);
  }
});

test("on small phones the wallet label and the Zakat label give way before anything spills", () => {
  assert.match(css, /@media\(max-width: 520px\) \{ \.giving-wallet-pill \.gw-label \{ display: none; \}/);
  assert.match(css, /@media\(max-width: 400px\) \{.*\.giving-zakat \.gz-label \{[^}]*clip:/);
});

test("header, tabs, page and footer share one centred edge, wider on large screens", () => {
  assert.match(css, /\.giving-site \.giving-width \{ width: auto; max-width: none; margin-inline: max\(var\(--giving-gutter\), \(100% - var\(--giving-measure\)\) \/ 2\); \}/);
  assert.match(css, /@media\(min-width: 1600px\) \{ :root \{ --giving-measure: 1440px; \} \}/);
  assert.match(css, /@media\(min-width: 1920px\) \{ :root \{ --giving-measure: 1560px; \} \}/);
});

test("tab strips wrap instead of cutting tabs off", () => {
  assert.match(css, /\.giving-site \.section-tabs \{ flex-wrap: wrap; overflow: visible;/);
  assert.doesNotMatch(css, /\.pro-tabs \{[^}]*flex-wrap: nowrap/);
});
