"use client";
// A small scroll-snap carousel for the campaign shelf. It replaces @astryxdesign/core's Carousel,
// whose stylesheet (about 340 KB) loaded on every page for this one rail. It keeps the same
// class names (astryx-carousel, astryx-carousel-scroller) and slide markup, so giving.css applies
// unchanged: snap paging, wrap-around at the ends, arrow keys / Home / End, and no smooth
// scrolling for people who ask for reduced motion.
import { Children, isValidElement, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";

export type CarouselHandle = { scrollNext: () => void; scrollPrev: () => void };

function edges(el: HTMLElement) {
  const at = Math.abs(el.scrollLeft);
  const end = Math.max(0, el.scrollWidth - el.clientWidth);
  return { overflow: end > 1, atStart: at <= 1, atEnd: at >= end - 1, end };
}

export default function RailCarousel({
  className,
  label,
  handleRef,
  loop = true,
  children,
}: {
  className?: string;
  label: string;
  handleRef?: Ref<CarouselHandle>;
  loop?: boolean;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const slides = Children.toArray(children);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const check = () => setOverflow(edges(el).overflow);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [slides.length]);

  const move = useCallback(
    (direction: 1 | -1 | "start" | "end") => {
      const el = scroller.current;
      if (!el) return;
      const behavior: ScrollBehavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      const sign = getComputedStyle(el).direction === "rtl" ? -1 : 1;
      const e = edges(el);
      if (direction === "start" || direction === "end") return el.scrollTo({ left: sign * (direction === "start" ? 0 : e.end), behavior });
      if (loop && e.overflow && ((direction === 1 && e.atEnd) || (direction === -1 && e.atStart)))
        return el.scrollTo({ left: sign * (direction === 1 ? 0 : e.end), behavior });
      const item = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
      el.scrollBy({ left: sign * direction * Math.max(el.clientWidth - item * 0.5, item), behavior });
    },
    [loop],
  );

  useImperativeHandle(handleRef, () => ({ scrollNext: () => move(1), scrollPrev: () => move(-1) }), [move]);

  return (
    <div className={"astryx-carousel rail-carousel" + (className ? " " + className : "")} role="region" aria-label={label} aria-roledescription="carousel">
      <div
        ref={scroller}
        className="astryx-carousel-scroller rail-scroller"
        role="group"
        aria-label={label}
        tabIndex={overflow ? 0 : -1}
        onKeyDown={(e) => {
          const key = { ArrowRight: 1, ArrowLeft: -1, Home: "start", End: "end" } as const;
          const k = e.key as keyof typeof key;
          if (!(k in key) || e.target !== e.currentTarget) return;
          e.preventDefault();
          const d = key[k];
          move(typeof d === "number" && getComputedStyle(e.currentTarget).direction === "rtl" ? (-d as 1 | -1) : d);
        }}
      >
        {slides.map((child, i) => (
          <div key={isValidElement(child) && child.key != null ? child.key : i} className="rail-slide" role="group" aria-roledescription="slide" aria-label={`Slide ${i + 1} of ${slides.length}`}>
            {child}
          </div>
        ))}
      </div>
    </div>
  );
}
