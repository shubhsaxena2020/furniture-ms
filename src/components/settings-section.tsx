"use client";

import * as React from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useHydrated } from "@/components/use-hydrated";
import { saveSettingsAction } from "@/actions/admin";
import type { SettingKey } from "@/lib/settings";

export type Meta = Record<string, { label: string; kind?: "rupees" | "lines" | "json" | "textarea" | "color" | "select"; options?: string[]; hint?: string }>;

/**
 * Generic editor for one settings section: strings, numbers, booleans, string lists (one per line),
 * rupee amounts (stored as paise) and structured lists (JSON). Validation happens on the server.
 */
export function SettingsSection({ k, value, meta }: { k: SettingKey; value: Record<string, unknown>; meta: Meta }) {
  const hydrated = useHydrated();
  const [draft, setDraft] = React.useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(
      Object.entries(value).map(([f, v]) => {
        const m = meta[f];
        if (typeof v === "boolean") return [f, v];
        if (m?.kind === "rupees") return [f, String((v as number) / 100)];
        if (m?.kind === "lines") return [f, (v as string[]).join("\n")];
        if (Array.isArray(v) || (v && typeof v === "object")) return [f, JSON.stringify(v, null, 1)];
        return [f, String(v ?? "")];
      }),
    ),
  );
  const [busy, start] = React.useTransition();
  const [err, setErr] = React.useState("");
  function build(): Record<string, unknown> | null {
    const out: Record<string, unknown> = {};
    for (const [f, orig] of Object.entries(value)) {
      const d = draft[f];
      const m = meta[f];
      if (typeof orig === "boolean") out[f] = Boolean(d);
      else if (m?.kind === "rupees") out[f] = Math.round(Number(d) * 100);
      else if (m?.kind === "lines") out[f] = String(d).split("\n").map((x) => x.trim()).filter(Boolean);
      else if (typeof orig === "number") out[f] = Number(d);
      else if (Array.isArray(orig) || (orig && typeof orig === "object")) {
        try {
          out[f] = JSON.parse(String(d));
        } catch {
          setErr(`"${m?.label ?? f}" is not valid JSON.`);
          return null;
        }
      } else out[f] = String(d);
    }
    return out;
  }
  return (
    <div className="grid gap-3">
      {Object.entries(value).map(([f, orig]) => {
        const m = meta[f] ?? { label: f };
        const id = `s-${k}-${f}`;
        if (typeof orig === "boolean")
          return (
            <label key={f} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(draft[f])} onChange={(e) => setDraft({ ...draft, [f]: e.target.checked })} /> {m.label}
            </label>
          );
        const big = m.kind === "lines" || m.kind === "json" || m.kind === "textarea" || Array.isArray(orig) || (orig && typeof orig === "object");
        return (
          <div key={f} className="grid gap-1">
            <Label htmlFor={id}>{m.label}</Label>
            {m.kind === "select" ? (
              <select id={id} className="h-9 rounded-lg border px-2 text-sm" value={String(draft[f])} onChange={(e) => setDraft({ ...draft, [f]: e.target.value })}>
                {m.options?.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : big ? (
              <Textarea id={id} rows={m.kind === "json" || typeof orig === "object" ? 6 : 4} className="font-mono text-xs" value={String(draft[f])} onChange={(e) => setDraft({ ...draft, [f]: e.target.value })} />
            ) : (
              <Input id={id} type={m.kind === "color" ? "color" : "text"} value={String(draft[f])} onChange={(e) => setDraft({ ...draft, [f]: e.target.value })} />
            )}
            {m.hint && <p className="text-xs text-muted-foreground">{m.hint}</p>}
          </div>
        );
      })}
      {err && <p className="text-sm text-red-600">{err}</p>}
      <Button
        className="w-fit"
        disabled={busy || !hydrated}
        data-testid={`save-settings-${k}`}
        onClick={() =>
          start(async () => {
            setErr("");
            const v = build();
            if (!v) return;
            const r = await saveSettingsAction(k, v);
            if (r.error) {
              setErr(r.error + (r.fieldErrors ? " " + Object.entries(r.fieldErrors).map(([a, b]) => `${a}: ${b}`).join("; ") : ""));
              toast.error(r.error);
            } else toast.success(r.message ?? "Saved");
          })
        }
      >
        {busy && <Loader2 className="animate-spin" />} Save
      </Button>
    </div>
  );
}
