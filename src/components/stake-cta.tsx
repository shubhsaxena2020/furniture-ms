"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";

/**
 * Primary CTA that reveals the concrete stake on hover and keyboard focus. The link's accessible
 * name stays the visible label; the stake is exposed as its description (aria-describedby).
 * WCAG 1.4.13: the tip stays while the pointer is over it, and Esc dismisses it whether it was
 * opened by hover or by focus; it comes back only after both pointer and focus have left.
 * Without a stake it renders a plain link.
 */
export function StakeCta({ href, label, stake, className }: { href: string; label: string; stake: string | null; className: string }) {
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = hovered || focused;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDismissed(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  if (!stake) return <Link href={href} className={className}>{label}</Link>;
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        if (!focused) setDismissed(false);
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        if (!hovered) setDismissed(false);
      }}
    >
      <Link href={href} className={className} aria-describedby={id}>{label}</Link>
      <span
        id={id}
        data-testid="cta-stake"
        data-dismissed={dismissed || undefined}
        className={`absolute right-0 top-full z-20 pt-1.5 transition-opacity ${open && !dismissed ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <span className="block whitespace-nowrap rounded-md bg-stone-900 px-2.5 py-1.5 text-[12px] font-medium text-white shadow-lg">{stake}</span>
      </span>
    </span>
  );
}
