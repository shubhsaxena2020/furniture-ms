"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

/** Re-renders the surrounding server page every `ms` while the tab is visible. */
export function AutoRefresh({ ms }: { ms: number }) {
  const router = useRouter();
  React.useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, ms);
    return () => clearInterval(t);
  }, [ms, router]);
  return null;
}
