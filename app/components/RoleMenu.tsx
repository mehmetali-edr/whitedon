"use client";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Glyph } from "./Glyph";

export type RolePage = { href: string; label: string; who: string; icon: (p: { size?: number }) => ReactNode; locked: boolean; on: boolean };

/**
 * "Role pages": one button in the tab strip that opens the pages for charities, signers, depots and
 * witnesses, each with who it is for. Closes on Escape, an outside click or a page change; on a narrow
 * screen it moves left so it never opens off screen.
 */
export default function RoleMenu({ pages, path }: { pages: RolePage[]; path: string }) {
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = pages.find((p) => p.on);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    list.current?.querySelector<HTMLElement>("a")?.focus();
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !list.current || !box.current) return;
    // the list opens at the button's left edge: move it left by whatever would stick out past the screen
    const left = box.current.getBoundingClientRect().left;
    const room = document.documentElement.clientWidth - 12;
    setShift(Math.max(0, Math.ceil(left + list.current.offsetWidth - room)));
  }, [open]);

  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(list.current?.querySelectorAll<HTMLElement>("a") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };

  return (
    <div className="role-menu" ref={box}>
      <button
        ref={button}
        type="button"
        className={current ? "role-menu-button on" : "role-menu-button"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {current ? <current.icon size={16} /> : <Glyph name="lock" size={13} />}
        {current ? current.label : "Role pages"}
        <svg className="role-menu-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div ref={list} id={id} role="menu" aria-label="Role pages" className="role-menu-list" style={shift ? { transform: `translateX(-${shift}px)` } : undefined} onKeyDown={move}>
          {pages.map((p) => (
            <Link key={p.href} role="menuitem" href={p.href} className={p.on ? "on" : ""} aria-current={p.on ? "page" : undefined} onClick={() => setOpen(false)}>
              <span className="rm-icon" aria-hidden><p.icon size={16} /></span>
              <span className="rm-text">
                <b>
                  {p.label}
                  {p.locked && <Glyph name="lock" size={11} />}
                </b>
                <small>{p.who}</small>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
