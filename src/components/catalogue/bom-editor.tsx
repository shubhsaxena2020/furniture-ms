"use client";

import { ScrollRegion } from "@/components/scroll-region";
import * as React from "react";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/form";
import { useHydrated } from "@/components/use-hydrated";
import { formatINR } from "@/lib/money";
import { saveBomAction } from "@/actions/admin";

type Mat = { id: string; name: string; unit: string; avgCost: number };
type Row = { key: number; materialId: string; variantId: string; qty: string; waste: string; note: string };

export function BomEditor({ productId, materials, variants, initial, canEdit }: { productId: string; materials: Mat[]; variants: { id: string; name: string }[]; initial: { materialId: string; variantId: string | null; qty: number; wastageBp: number; note: string }[]; canEdit: boolean }) {
  const hydrated = useHydrated();
  const [rows, setRows] = React.useState<Row[]>(initial.map((l, i) => ({ key: i, materialId: l.materialId, variantId: l.variantId ?? "", qty: String(l.qty), waste: String(l.wastageBp / 100), note: l.note })));
  const [busy, start] = React.useTransition();
  const [nextKey, setNextKey] = React.useState(initial.length + 1);
  const cost = rows.reduce((s, r) => {
    const m = materials.find((x) => x.id === r.materialId);
    return s + (m && !r.variantId ? Number(r.qty) * (1 + Number(r.waste) / 100) * m.avgCost : 0);
  }, 0);
  const set = (k: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === k ? { ...r, ...p } : r)));
  function save() {
    start(async () => {
      const lines = rows.map((r) => ({ materialId: r.materialId, variantId: r.variantId || null, qty: Number(r.qty), wastageBp: Math.round(Number(r.waste) * 100), note: r.note }));
      if (lines.some((l) => !(l.qty > 0) || !Number.isFinite(l.wastageBp))) {
        toast.error("Quantities must be positive numbers.");
        return;
      }
      const res = await saveBomAction({ productId, lines });
      if (res.error) toast.error(res.error);
      else toast.success(res.message ?? "Saved");
    });
  }
  return (
    <div>
      <ScrollRegion label="Bill of materials" className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-1.5">Material</th>
              <th>Applies to</th>
              <th>Qty / piece</th>
              <th>Wastage %</th>
              <th>Note</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const m = materials.find((x) => x.id === r.materialId);
              return (
                <tr key={r.key} className="border-b border-stone-100">
                  <td className="py-1.5 pr-2">
                    <NativeSelect aria-label="Material" value={r.materialId} onChange={(e) => set(r.key, { materialId: e.target.value })} disabled={!canEdit}>
                      {materials.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} ({x.unit})
                        </option>
                      ))}
                    </NativeSelect>
                  </td>
                  <td className="pr-2">
                    <NativeSelect aria-label="Applies to variant" value={r.variantId} onChange={(e) => set(r.key, { variantId: e.target.value })} disabled={!canEdit}>
                      <option value="">All variants</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </td>
                  <td className="pr-2">
                    <Input aria-label="Quantity per piece" className="w-24" inputMode="decimal" value={r.qty} onChange={(e) => set(r.key, { qty: e.target.value })} disabled={!canEdit} />
                    <span className="text-[11px] text-muted-foreground">{m ? `${m.unit} · ${formatINR(Math.round(Number(r.qty) * m.avgCost))}` : ""}</span>
                  </td>
                  <td className="pr-2">
                    <Input aria-label="Wastage percent" className="w-20" inputMode="decimal" value={r.waste} onChange={(e) => set(r.key, { waste: e.target.value })} disabled={!canEdit} />
                  </td>
                  <td className="pr-2">
                    <Input aria-label="Note" value={r.note} onChange={(e) => set(r.key, { note: e.target.value })} disabled={!canEdit} />
                  </td>
                  <td>
                    {canEdit && (
                      <button type="button" aria-label="Remove material" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="rounded p-1.5 text-stone-500 hover:bg-stone-100">
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
      <p className="mt-2 text-sm">
        Material cost per piece (all-variant lines, incl. wastage): <b className="tabular">{formatINR(Math.round(cost))}</b>
      </p>
      {canEdit && (
        <div className="mt-3 flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hydrated}
            onClick={() => {
              setRows((rs) => [...rs, { key: nextKey, materialId: materials[0]?.id ?? "", variantId: "", qty: "1", waste: "0", note: "" }]);
              setNextKey((k) => k + 1);
            }}
          >
            <Plus /> Add material
          </Button>
          <Button type="button" size="sm" disabled={busy || !hydrated} data-testid="save-bom" onClick={save}>
            {busy && <Loader2 className="animate-spin" />} Save BOM
          </Button>
        </div>
      )}
    </div>
  );
}
