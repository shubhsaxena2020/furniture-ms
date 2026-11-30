"use client";

import * as React from "react";
import { Printer } from "lucide-react";

/** Opens the browser print dialog once (A4, "Save as PDF" works the same way). */
export function AutoPrint({ enabled = true }: { enabled?: boolean }) {
  const done = React.useRef(false);
  React.useEffect(() => {
    if (!enabled || done.current) return;
    done.current = true;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [enabled]);
  return (
    <button onClick={() => window.print()} className="no-print fixed top-3 right-3 z-50 flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-2 text-sm text-white shadow">
      <Printer className="size-4" /> Print / Save as PDF
    </button>
  );
}
