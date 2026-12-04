import { formatINR } from "@/lib/money";
import { ScrollRegion } from "@/components/scroll-region";
import { KIND_LABEL } from "@/components/kit";

type L = { id: string; kind: string; description: string; specs: { l?: number; w?: number; h?: number; wood?: string; finish?: string; fabric?: string; notes?: string }; qty: number; unitPrice: number; discount: number; hsn: string; taxRateBp: number; taxable: number; tax: number; amount: number };

export function specText(s: L["specs"]) {
  return [s.l && s.w ? `${s.l}×${s.w}${s.h ? `×${s.h}` : ""} in` : "", s.wood, s.finish, s.fabric, s.notes].filter(Boolean).join(" · ");
}

/** Line table shared by quotations, orders and printouts. */
export function DocLines({ lines, extra }: { lines: L[]; extra?: (l: L) => React.ReactNode }) {
  return (
    <ScrollRegion label="Line items" className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[640px] text-sm" data-testid="doc-lines">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-2 pr-2">#</th>
            <th className="py-2 pr-2">Item</th>
            <th className="py-2 pr-2">HSN</th>
            <th className="py-2 pr-2 text-right">Qty</th>
            <th className="py-2 pr-2 text-right">Rate</th>
            <th className="py-2 pr-2 text-right">Disc.</th>
            <th className="py-2 pr-2 text-right">Taxable</th>
            <th className="py-2 pr-2 text-right">GST</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id} className="border-b border-stone-100 align-top">
              <td className="py-2 pr-2 text-muted-foreground">{i + 1}</td>
              <td className="py-2 pr-2">
                <p className="font-medium">{l.description}</p>
                <p className="text-xs text-muted-foreground">
                  {KIND_LABEL[l.kind] ?? l.kind}
                  {specText(l.specs) ? ` · ${specText(l.specs)}` : ""}
                </p>
                {extra?.(l)}
              </td>
              <td className="py-2 pr-2 text-xs">{l.hsn}</td>
              <td className="tabular py-2 pr-2 text-right">{l.qty}</td>
              <td className="tabular py-2 pr-2 text-right">{formatINR(l.unitPrice)}</td>
              <td className="tabular py-2 pr-2 text-right">{l.discount ? formatINR(l.discount) : "—"}</td>
              <td className="tabular py-2 pr-2 text-right">{formatINR(l.taxable)}</td>
              <td className="tabular py-2 pr-2 text-right text-xs">
                {l.taxRateBp / 100}%<br />
                {formatINR(l.tax)}
              </td>
              <td className="tabular py-2 text-right font-medium">{formatINR(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

export function Totals({ rows }: { rows: [string, number, boolean?][] }) {
  return (
    <dl className="ml-auto max-w-xs space-y-1 text-sm">
      {rows.map(([k, v, strong]) => (
        <div key={k} className={strong ? "flex justify-between border-t pt-1.5 text-base font-semibold" : "flex justify-between"}>
          <dt className={strong ? "" : "text-muted-foreground"}>{k}</dt>
          <dd className="tabular">{formatINR(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
