"use client";
// The "Give quietly" checkbox shown before paying, with its plain limits.
import { QUIET_NOTE } from "@/lib/quiet";

export default function QuietToggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="quiet-toggle">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>
        <b>Give quietly</b>
        <span className="note">{QUIET_NOTE} Your wallet asks you to sign one more message for this (free, no money moves).</span>
      </span>
    </label>
  );
}
