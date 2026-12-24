// Donation assistant intent: thanks and questions must not produce a donation split.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatKind, detectIntent, replyLang } from "../lib/assistantIntent.ts";

test("chat messages get no donation", () => {
  for (const t of ["Teşekkürler", "thanks!", "Thank you", "sağol", "merhaba", "hi", "is this safe?", "nasıl çalışıyor", "how does donating work?", "WhiteDon nedir", "ok", "what is a certificate?", "what's the intent here", "nice content"])
    assert.equal(detectIntent(t), "chat", t);
});

test("donation requests still get a split", () => {
  for (const t of ["$80 for the quake and trees", "50 dolar çocuklara", "I want to donate", "bağış yapmak istiyorum", "help the animals", "wherever it's needed most", "deprem için", "100 tl"])
    assert.equal(detectIntent(t), "donate", t);
});

test("chat kinds", () => {
  assert.equal(chatKind("Teşekkürler"), "thanks");
  assert.equal(chatKind("sağol"), "thanks");
  assert.equal(chatKind("merhaba"), "greeting");
  assert.equal(chatKind("is this safe?"), "trust");
  assert.equal(chatKind("dernek paramı çalar mı"), "trust");
  assert.equal(chatKind("nasıl çalışıyor"), "how");
  assert.equal(chatKind("ok"), "other");
});

test("reply language follows the donor", () => {
  assert.equal(replyLang("Teşekkürler", "en"), "tr");
  assert.equal(replyLang("thanks", "tr"), "en");
  assert.equal(replyLang("ok", "tr"), "tr");
});
