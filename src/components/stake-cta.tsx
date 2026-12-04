"use client";

import Link from "next/link";
import { useId, useState } from "react";

/**
 * Primary CTA that reveals the concrete stake on hover and keyboard focus. The link's accessible
 * name stays the visible label; the stake is exposed as its description (aria-describedby) and can
 * be dismissed with Esc (WCAG 1.4.13). Without a stake it renders a plain link.
 */
export function StakeCta({ href, label, stake, className }: { href: string; label: string; stake: string | null; className: string }) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);
  if (!stake) return <Link href={href} className={className}>{label}</Link>;
  return (
    <span
      className="group relative inline-flex"
      onMouseLeave={() => setDismissed(false)}
      onBlur={() => setDismissed(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setDismissed(true);
      }}
    >
      <Link href={href} className={className} aria-describedby={id}>{label}</Link>
      <span
        id={id}
        data-testid="cta-stake"
        data-dismissed={dismissed || undefined}
        className="pointer-events-none absolute right-0 top-full z-20 pt-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 data-[dismissed]:!opacity-0"
      >
        <span className="block whitespace-nowrap rounded-md bg-stone-900 px-2.5 py-1.5 text-[12px] font-medium text-white shadow-lg">{stake}</span>
      </span>
    </span>
  );
}
