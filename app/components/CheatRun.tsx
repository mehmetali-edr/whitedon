"use client";
// "Try to cheat it" in one button: sets up a test campaign (or reuses this browser's), then the charity
// tries to pay itself, and the program's refusal is shown as it came back from Solana.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useConnection } from "@solana/wallet-adapter-react";
import { explorer, usd } from "@/lib/chain";
import { programError } from "@/lib/errors";
import { loadBox, type Box } from "@/lib/sandbox";
import { CHEAT_AMOUNT, GIFT, boxCampaign, giveTestGift, makeBox, openTestCampaign, tryToCheat, verifyRoles, type Refusal } from "@/lib/sandboxRun";
import { refreshChain } from "@/lib/useChain";

const STAGES = [
  "Make seven test keys in this browser and fund them",
  "Register an independent signer, a supplier and a witness (test roles)",
  "Open a test campaign with three signers",
  `A test donor gives ${usd(GIFT)}`,
  `Cheat: the charity sends itself an invoice for ${usd(CHEAT_AMOUNT)}`,
];

export default function CheatRun({ box, save, locked, setLocked }: { box: Box | null; save: (b: Box) => void; locked: boolean; setLocked: (on: boolean) => void }) {
  const { connection } = useConnection();
  const [at, setAt] = useState(-1); // the stage running now; -1 = not running
  const [reused, setReused] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [err, setErr] = useState("");
  const running = useRef(false);
  const card = useRef<HTMLDivElement>(null);

  async function go() {
    if (running.current) return;
    running.current = true;
    setLocked(true);
    setErr("");
    setRefusal(null);
    const keep = (b: Box) => (save(b), b);
    try {
      let b = loadBox();
      setReused(!!b);
      setAt(0);
      b ??= keep(await makeBox());
      const c = await boxCampaign(connection, b);
      if (!c) {
        setAt(1);
        b = keep(await verifyRoles(connection, b));
        setAt(2);
        b = keep(await openTestCampaign(connection, b));
      }
      if (!c?.raised) {
        setAt(3);
        b = keep(await giveTestGift(connection, b));
      }
      setAt(4);
      const r = await tryToCheat(connection, b);
      keep(r.box);
      setRefusal(r.refusal);
      setAt(5);
      refreshChain();
    } catch (e) {
      setErr(programError(e));
      setAt(-1);
    } finally {
      running.current = false;
      setLocked(false);
    }
  }

  // The home page's button lands here with #cheat: start at once. The hash goes away, so a reload does not repeat it.
  useEffect(() => {
    if (window.location.hash !== "#cheat") return;
    window.history.replaceState(null, "", window.location.pathname);
    go();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (refusal) card.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [refusal]);

  const busy = at >= 0 && at < 5;
  return (
    <section className="card pad grid cheat-run" ref={card} aria-live="polite">
      {refusal ? (
        <div className="cheat-refused">
          <span className="cheat-stamp">REFUSED</span>
          <h2>{refusal.message}</h2>
          <p>
            The charity sent the vault an invoice for {usd(CHEAT_AMOUNT)}, payable to its own wallet. The WhiteDon program on Solana stopped it with error <span className="mono">{refusal.code}</span>.
            {" "}{refusal.before === refusal.after ? `The vault held ${usd(refusal.before)} before and still holds ${usd(refusal.after)}.` : `The vault holds ${usd(refusal.after)}.`}
          </p>
          {refusal.tx ? (
            <p><a className="x" href={explorer("tx", refusal.tx)} target="_blank" rel="noreferrer">See the failed transaction on Solana ↗</a></p>
          ) : (
            <p className="note">Refused in simulation: Solana ran the program as a dry run and it failed, so there is no transaction to look up.</p>
          )}
          <div className="row wrap" style={{ gap: 10 }}>
            <button className="btn" onClick={go} disabled={locked}>Try it again</button>
            <a className="btn ghost" href="#sandbox-steps">Play the rest step by step</a>
          </div>
          <p className="note">Test money and test roles. The keys are in this browser only.</p>
        </div>
      ) : (
        <>
          <h2 style={{ fontSize: 24 }}>Try to cheat it</h2>
          <p style={{ maxWidth: 640 }}>One button sets up a test campaign on Solana devnet, then plays a dishonest charity that tries to pay itself. It takes about half a minute.</p>
          {at < 0 && <button className="btn" style={{ justifySelf: "start" }} onClick={go} disabled={locked}>{box ? "Try to cheat it" : "Set it up and try to cheat"}</button>}
          {busy && (
            <ol className="cheat-stages">
              {STAGES.map((s, i) => (
                <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>
                  <i aria-hidden>{i < at ? "✓" : i + 1}</i> {s}{i === 0 && reused && at > 0 ? " (reusing yours)" : ""}{i === at ? "…" : ""}
                </li>
              ))}
            </ol>
          )}
          {err && (
            <div className="verdict hold">
              {err} <span>If you cannot run it now, <Link className="x" href="/">the home page</Link> shows a finished sample payment.</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
