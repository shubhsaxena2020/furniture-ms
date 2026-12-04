"use client";

import * as React from "react";

type Tag = "div" | "nav" | "ol" | "pre";

/** Tags that carry no semantics of their own; only these get role="region" when focusable. */
const ROLELESS: Tag[] = ["div", "pre"];

/** Accessible name for an unlabelled scroller: caption, inner table label, nearest heading. */
function deriveName(el: HTMLElement): string {
  const caption = el.querySelector("caption")?.textContent?.trim();
  if (caption) return caption;
  const inner = el.querySelector("table")?.getAttribute("aria-label");
  if (inner) return inner;
  const scope = el.closest("section, article, [role=dialog], main");
  const heading = scope?.querySelector("h2, h3, h1")?.textContent?.trim();
  return heading ? `${heading} (scrollable)` : "Scrollable content";
}

/**
 * A horizontally/vertically scrolling container that is only a keyboard tab stop while it
 * actually overflows (axe scrollable-region-focusable). Server markup has no tabIndex; it is added
 * after mount, together with role="region" and an accessible name, and removed again when the
 * content stops overflowing. nav / ol keep their own role (landmark / list) and just need a label.
 */
export function ScrollRegion({
  as = "div",
  label,
  labelledBy,
  className,
  children,
  ...rest
}: {
  as?: Tag;
  label?: string;
  labelledBy?: string;
  className?: string;
  children: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "role" | "tabIndex">) {
  const ref = React.useRef<HTMLElement>(null);
  const [overflowing, setOverflowing] = React.useState(false);
  const [derived, setDerived] = React.useState<string>();

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const over = el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
      setOverflowing(over);
      if (over) setDerived(deriveName(el));
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => ro.disconnect();
  }, []);

  const Tag = as as React.ElementType;
  const explicit = (rest as { "aria-label"?: string })["aria-label"];
  const focusProps = overflowing
    ? {
        tabIndex: 0,
        ...(ROLELESS.includes(as) ? { role: "region" } : {}),
        ...(labelledBy ? { "aria-labelledby": labelledBy } : { "aria-label": label ?? explicit ?? derived }),
      }
    : {};
  return (
    <Tag ref={ref} {...rest} {...(!overflowing && label && as !== "div" && as !== "pre" ? { "aria-label": label } : {})} {...focusProps} className={className}>
      {children}
    </Tag>
  );
}
