// The payment page's "what now" line: one message and at most one button for every state. Pure.
import { filsText, type Method, type PayState } from "./model";

export type NextAction = { kind: "resume" | "retry" | "recheck" | "controls" | "zakat"; label: string };
export type Next = { tone: "fair" | "hold" | "warn"; text: string; action: NextAction | null };

const RETRY: NextAction = { kind: "retry", label: "Start a new test payment" };

export function nextFor(p: {
  state: PayState; method: Method; kept: number; reason?: string;
  /** The provider's page cannot be reopened from here and closes the order by itself (Tap: after 10 minutes). */
  closesItself?: boolean; testControls: boolean; resumable: boolean;
  settled: boolean; allocated: boolean; delivered: boolean;
}): Next {
  const aani = p.method === "aani";
  switch (p.state) {
    case "pending":
      if (p.closesItself && !p.resumable) return { tone: "fair", text: "Waiting for the payment page. This page keeps checking. If the payment page is stuck, close it and start a new test payment: this one closes by itself within 10 minutes, and nothing is taken twice.", action: RETRY };
      return { tone: "fair", text: aani ? "Waiting for the approval in the bank app. This is the same request: nothing is charged twice." : "Waiting for the payment page. This is the same order: nothing is charged twice.",
        action: p.resumable ? { kind: "resume", label: aani ? "Open the request again" : "Open the payment page again" } : { kind: "recheck", label: "Check again" } };
    case "unknown":
      return { tone: "warn", text: "The provider has not given a clear answer yet. This page keeps checking; nothing is charged twice.", action: { kind: "recheck", label: "Check again" } };
    case "failed":
      return { tone: "hold", text: `${aani ? "Declined in the bank app" : "The card was declined"}${p.reason ? `: ${p.reason}` : ""}. Nothing was taken.`, action: RETRY };
    case "cancelled":
      return { tone: "hold", text: `${aani ? "No answer came in time, or the request was cancelled" : "The payment was cancelled on the payment page"}${p.reason ? ` (${p.reason})` : ""}. Nothing was taken.`, action: RETRY };
    case "refunded":
      return { tone: "hold", text: "Refunded in full. Nothing from this payment reaches the charity.", action: RETRY };
    case "chargeback":
      return { tone: "hold", text: "The card holder's bank took this payment back. Nothing from it reaches the charity.", action: RETRY };
    case "needs_review":
      return { tone: "warn", text: "Kept for review: what the provider reported does not match what was confirmed. No record is issued until someone checks it; in this test nobody does.", action: RETRY };
    case "succeeded":
    case "refunded_partial": {
      const part = p.state === "refunded_partial" ? `Partly refunded: ${filsText(p.kept)} kept. ` : "";
      if (p.delivered) return { tone: "fair", text: `${part}Every step has its evidence: paid, settled, allocated and delivered.`, action: { kind: "zakat", label: "Back to zakat" } };
      const step = !p.settled ? "Settle to the charity" : !p.allocated ? "Allocate to the scholarship" : "Record the delivery";
      const who = !p.settled ? "the payment provider settles it to the charity" : !p.allocated ? "the charity records which scholarship it funds" : "the charity records the stipend paid to the student";
      return p.testControls
        ? { tone: "fair", text: `${part}Paid. Next, ${who}. In this demo, press “${step}” in the test controls.`, action: { kind: "controls", label: "Go to the test controls" } }
        : { tone: "fair", text: `${part}Paid. Next, ${who}. This page shows it when the evidence comes in.`, action: null };
    }
  }
}
