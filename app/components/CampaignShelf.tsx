"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import RailCarousel, { type CarouselHandle } from "./RailCarousel";
import { CATEGORIES, type CampaignMeta } from "@/lib/catalog";
import { type CampaignView, usd } from "@/lib/chain";
import { zakatEligible } from "@/lib/zakat";
import { zakatLabel } from "@/lib/zakatLabel";
import { useZakatReviews } from "@/lib/useZakatReviews";
import { IconHeart, IconMoonStar } from "./Icons";

const savedKey = "whitedon-saved-campaigns";
const filters = ["All", "Zakat", "Sadaqah", "Saved"] as const;

function Chevron({ back = false }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={back ? "m15 5-7 7 7 7" : "m9 5 7 7-7 7"} />
    </svg>
  );
}

export default function CampaignShelf({
  campaigns,
  byId,
}: {
  campaigns: CampaignMeta[];
  byId: Map<number, CampaignView>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [saved, setSaved] = useState<number[]>([]);
  const reviews = useZakatReviews();
  const rail = useRef<CarouselHandle>(null);
  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(savedKey) ?? "[]");
      if (Array.isArray(ids)) setSaved(ids.filter(Number.isInteger));
    } catch {
      /* A private browser can disable local storage. */
    }
  }, []);
  function toggle(id: number) {
    const ids = saved.includes(id) ? saved.filter((n) => n !== id) : [...saved, id];
    setSaved(ids);
    try {
      localStorage.setItem(savedKey, JSON.stringify(ids));
    } catch {
      /* session only */
    }
  }

  const cards = campaigns
    .filter(
      (m) =>
        !expanded ||
        filter === "All" ||
        (filter === "Saved" ? saved.includes(m.id) : zakatEligible(m.category) === (filter === "Zakat")),
    )
    .map((m) => {
      const campaign = byId.get(m.id);
      const zakat = zakatEligible(m.category);
      const liked = saved.includes(m.id);
      return (
        <article key={m.id} className="cause">
          <Link href={"/campaign/" + m.slug}>
            <figure>
              <img src={m.photo} alt="" width={619} height={410} />
              {zakat && (
                <figcaption>
                  <IconMoonStar />
                  {zakatLabel(m.id, reviews, true)}
                </figcaption>
              )}
            </figure>
            <div className="cause-info">
              <small>{CATEGORIES[m.category].label}</small>
              <h3>{m.title}</h3>
              <p>{m.org}</p>
              <progress
                value={campaign?.raised}
                max={campaign?.goal || m.goalUsd}
                aria-label={m.title + " funding"}
              />
              {campaign ? (
                <p>
                  <strong>{usd(campaign.raised)}</strong> of {usd(campaign.goal)}{" "}
                  <span>{usd(campaign.spent)} paid out</span>
                </p>
              ) : (
                <p>
                  Goal <strong>{usd(m.goalUsd)}</strong>
                </p>
              )}
            </div>
          </Link>
          <button
            type="button"
            className="cause-save"
            onClick={() => toggle(m.id)}
            aria-pressed={liked}
            aria-label={(liked ? "Unsave " : "Save ") + m.title}
          >
            <IconHeart />
          </button>
        </article>
      );
    });

  return (
    <section id="campaigns" className="giving-width giving-shelf" aria-labelledby="shelf-title">
      <div className="shelf-heading">
        <h2 id="shelf-title">{expanded ? "Discover campaigns" : "Fundraising now"}</h2>
        <div className="shelf-actions">
          <button
            className="shelf-more"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
              setFilter("All");
            }}
          >
            {expanded ? "Show less" : "View all"}
          </button>
          {!expanded && (
            <>
              <button
                className="shelf-arrow"
                aria-label="Previous campaigns"
                onClick={() => rail.current?.scrollPrev()}
              >
                <Chevron back />
              </button>
              <button
                className="shelf-arrow"
                aria-label="Next campaigns"
                onClick={() => rail.current?.scrollNext()}
              >
                <Chevron />
              </button>
            </>
          )}
        </div>
      </div>
      <p className="shelf-caption">Sample campaigns with test money. Pictures are illustrations, not photos of real recipients.</p>
      {expanded ? (
        <>
          <div className="shelf-tabs">
            {filters.map((f) => (
              <button key={f} aria-pressed={f === filter} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
          {cards.length ? (
            <div className="cause-grid">{cards}</div>
          ) : (
            <p>Use the heart on a campaign to save it here.</p>
          )}
        </>
      ) : (
        <RailCarousel className="cause-rail" label="Sample campaigns" handleRef={rail} loop>
          {cards}
        </RailCarousel>
      )}
      <p className="shelf-links">
        <Link href="/zakat#asnaf">Who can receive zakat?</Link> &nbsp;{" "}
        <Link href="/sadaqah">Sadaqah campaigns</Link>
      </p>
    </section>
  );
}
