"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/form";
import { useHydrated } from "@/components/use-hydrated";
import { formatINR } from "@/lib/money";
import { createPurchaseAction } from "@/actions/ops";

type Item = { id: string; label: string; kind: "material" | "variant"; cost: number; rateBp: number };
type Row = { key: number; itemId: string; qty: string; cost: string; rate: string };

export function PurchaseComposer({ suppliers, locations, items }: { suppliers: { id: string; name: string }[]; locations: { id: string; name: string; kind: string }[]; items: Item[] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [supplierId, setSupplier] = React.useState(suppliers[0]?.id ?? "");
  const [locationId, setLocation] = React.useState(locations.find((l) => l.kind === "workshop")?.id ?? locations[0]?.id ?? "");
  const [expected, setExpected] = React.useState("");
  const [rows, setRows] = React.useState<Row[]>([]);
  const [nextKey, setNextKey] = React.useState(1);
  const [busy, start] = React.useTransition();
  const add = (id: string) => {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    setRows((rs) => [...rs, { key: nextKey, itemId: id, qty: "1", cost: String(it.cost / 100), rate: String(it.rateBp / 100) }]);
    setNextKey((k) => k + 1);
  };
  const total = rows.reduce((s, r) => s + Number(r.qty) * Number(r.cost) * (1 + Number(r.rate) / 100), 0);
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">
          Supplier
          <NativeSelect value={supplierId} onChange={(e) => setSupplier(e.target.value)} aria-label="Supplier">
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm">
          Receive into
          <NativeSelect value={locationId} onChange={(e) => setLocation(e.target.value)} aria-label="Receive into">
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm">
          Expected on
          <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} aria-label="Expected date" />
        </label>
      </div>
      <div className="rounded-xl border bg-white p-4">
        <Label className="text-sm">Add item</Label>
        <NativeSelect className="mt-1 h-9" value="" onChange={(e) => add(e.target.value)} aria-label="Add item" disabled={!hydrated}>
          <option value="">Choose a material or product…</option>
          <optgroup label="Raw materials">
            {items.filter((i) => i.kind === "material").map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Finished products (bought in)">
            {items.filter((i) => i.kind === "variant").map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </optgroup>
        </NativeSelect>
        <div className="mt-3 space-y-2">
          {rows.map((r) => {
            const it = items.find((x) => x.id === r.itemId)!;
            const set = (p: Partial<Row>) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, ...p } : x)));
            return (
              <div key={r.key} className="grid grid-cols-2 items-end gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_100px_120px_80px_auto]">
                <p className="col-span-2 text-sm sm:col-span-1">{it.label}</p>
                <Input aria-label="Quantity" inputMode="decimal" value={r.qty} onChange={(e) => set({ qty: e.target.value })} />
                <Input aria-label="Unit cost (excl. GST)" inputMode="decimal" value={r.cost} onChange={(e) => set({ cost: e.target.value })} />
                <Input aria-label="GST %" inputMode="decimal" value={r.rate} onChange={(e) => set({ rate: e.target.value })} />
                <button type="button" aria-label="Remove" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="rounded p-2 text-stone-500 hover:bg-stone-100">
                  <Trash2 className="size-4" />
                </button>
              </div>
            );
          })}
          {rows.length > 0 && <p className="text-xs text-muted-foreground">Columns: quantity · unit cost ₹ before GST · GST %</p>}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <p className="text-sm">
            Total incl. GST: <b className="tabular">{formatINR(Math.round(total * 100))}</b>
          </p>
          <Button
            disabled={busy || !rows.length || !hydrated}
            data-testid="save-po"
            onClick={() =>
              start(async () => {
                const r = await createPurchaseAction({
                  supplierId,
                  locationId,
                  expectedDate: expected || undefined,
                  lines: rows.map((x) => {
                    const it = items.find((i) => i.id === x.itemId)!;
                    return { materialId: it.kind === "material" ? it.id : null, variantId: it.kind === "variant" ? it.id : null, qty: Number(x.qty), unitCost: Math.round(Number(x.cost) * 100), taxRateBp: Math.round(Number(x.rate) * 100) };
                  }),
                });
                if (r.error) return void toast.error(r.error);
                toast.success(r.message ?? "Saved");
                router.push(`/purchases/${(r.data as { id: string }).id}`);
              })
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : <Plus />} Create purchase order
          </Button>
        </div>
      </div>
    </div>
  );
}
