import Link from "next/link";
import { TEAM, initials } from "@/lib/team";

/** "Who is behind WhiteDon": low on the home page, and the body of /about. */
export default function Team({ full = false }: { full?: boolean }) {
  return (
    <section className="team" aria-label="Who is behind WhiteDon">
      {!full && (
        <div className="section-title">
          <div><h2>Who is behind <em>WhiteDon</em></h2></div>
          <Link href="/about" className="btn ghost sm">About WhiteDon</Link>
        </div>
      )}
      <div className="team-grid">
        {TEAM.map((m) => (
          <div className="card pad team-card" key={m.name}>
            <span className="team-avatar" aria-hidden>{initials(m.name)}</span>
            <div className="grid" style={{ gap: 4 }}>
              <b style={{ fontSize: 17 }} translate="no">{m.name}</b>
              <span>{m.role}</span>
              <span className="note">{m.bio}</span>
              <span className="row wrap" style={{ gap: 12 }}>
                {m.github && <a className="x" href={m.github} target="_blank" rel="noreferrer">GitHub ↗</a>}
                {m.linkedin && <a className="x" href={m.linkedin} target="_blank" rel="noreferrer">LinkedIn ↗</a>}
              </span>
            </div>
          </div>
        ))}
        <div className="card pad note">
          Built at the Dev3pack Global Hackathon in November 2026, where it came 2nd in Türkiye in the Best Agentic App category.
        </div>
      </div>
    </section>
  );
}
