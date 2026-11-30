"use client";

import * as React from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/form";
import { useHydrated } from "@/components/use-hydrated";
import { EngineNote } from "@/components/kit";
import { formatINR } from "@/lib/money";
import { askAction, priceAdviceAction } from "@/actions/ai";

type Answer = { intent: string; period: string; answer: string; rows?: [string, string][]; engine: "rules" | "llm" };

export function AskBox({ suggestions }: { suggestions: string[] }) {
  const hydrated = useHydrated();
  const [q, setQ] = React.useState("");
  const [a, setA] = React.useState<Answer | null>(null);
  const [err, setErr] = React.useState("");
  const [busy, start] = React.useTransition();
  const ask = (text: string) =>
    start(async () => {
      setErr("");
      const fd = new FormData();
      fd.set("q", text);
      const r = await askAction({}, fd);
      if (r.error) setErr(r.error);
      else setA(r.data as Answer);
    });
  return (
    <div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) ask(q);
        }}
      >
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Which category has the best margin this quarter?" aria-label="Ask a question" data-testid="ask-input" />
        <Button type="submit" disabled={busy || !hydrated} data-testid="ask-submit">
          {busy ? <Loader2 className="animate-spin" /> : <Send />} Ask
        </Button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            disabled={!hydrated}
            className="rounded-full border bg-white px-2.5 py-1 text-xs hover:bg-stone-50"
            onClick={() => {
              setQ(s);
              ask(s);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
      {a && (
        <div className="mt-4 space-y-2" data-testid="ask-answer">
          <p className="text-sm font-medium">{a.answer}</p>
          {a.rows && a.rows.length > 0 && (
            <table className="w-full text-sm">
              <tbody>
                {a.rows.map(([k, v]) => (
                  <tr key={k} className="border-b border-stone-100">
                    <td className="py-1">{k}</td>
                    <td className="py-1 text-right">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <EngineNote engine={a.engine} />
        </div>
      )}
    </div>
  );
}

export function PriceTool({ products }: { products: { id: string; label: string; variants: { id: string; name: string; dims: { l: number; w: number; h: number } | null }[] }[] }) {
  const hydrated = useHydrated();
  const [pid, setPid] = React.useState(products[0]?.id ?? "");
  const p = products.find((x) => x.id === pid);
  const [vid, setVid] = React.useState(p?.variants[0]?.id ?? "");
  const [dims, setDims] = React.useState({ l: "", w: "", h: "" });
  const [res, setRes] = React.useState<{ suggested: number; floor: number; target: number; cost: { material: number; labour: number; overhead: number; total: number }; reasons: string[]; factor: number } | null>(null);
  const [err, setErr] = React.useState("");
  const [busy, start] = React.useTransition();
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <NativeSelect
          aria-label="Product"
          value={pid}
          onChange={(e) => {
            setPid(e.target.value);
            setVid(products.find((x) => x.id === e.target.value)?.variants[0]?.id ?? "");
            setRes(null);
          }}
        >
          {products.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Reference variant" value={vid} onChange={(e) => setVid(e.target.value)}>
          {p?.variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} {v.dims ? `(${v.dims.l}×${v.dims.w}×${v.dims.h} in)` : ""}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(["l", "w", "h"] as const).map((k) => (
          <Input key={k} placeholder={`${k.toUpperCase()} inches (custom size)`} aria-label={`${k} inches`} inputMode="decimal" value={dims[k]} onChange={(e) => setDims({ ...dims, [k]: e.target.value })} />
        ))}
      </div>
      <Button
        className="w-fit"
        disabled={busy || !hydrated}
        data-testid="price-tool-run"
        onClick={() =>
          start(async () => {
            setErr("");
            const r = await priceAdviceAction({ productId: pid, variantId: vid || null, specs: { l: Number(dims.l) || undefined, w: Number(dims.w) || undefined, h: Number(dims.h) || undefined } });
            if (r.error) setErr(r.error);
            else setRes(r.data as typeof res);
          })
        }
      >
        {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Suggest price
      </Button>
      {err && <p className="text-sm text-red-600">{err}</p>}
      {res && (
        <div className="rounded-lg border bg-stone-50 p-3 text-sm" data-testid="price-result">
          <p className="text-lg">
            Quote <b>{formatINR(res.suggested)}</b> <span className="text-sm text-muted-foreground">(target {formatINR(res.target)}, never below {formatINR(res.floor)})</span>
          </p>
          <p className="text-xs text-muted-foreground">Size factor vs reference: ×{res.factor}</p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5">
            {res.reasons.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      <EngineNote engine="rules">Built-in costing engine: BOM × current material costs + labour + overhead, your margin rules and your own quotation win-rates. No AI model is needed.</EngineNote>
    </div>
  );
}
