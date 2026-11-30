"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Search, Sparkles, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/form";
import { useHydrated } from "@/components/use-hydrated";
import { computeLines } from "@/lib/gst";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import { quickCustomerAction, saveOrderAction, saveQuoteAction, searchCustomersAction, type DocPayload } from "@/actions/sales";
import { priceAdviceAction } from "@/actions/ai";

export type VariantOpt = {
  id: string;
  productId: string;
  sku: string;
  label: string;
  category: string;
  kind: "stock" | "made_to_order" | "both";
  price: number;
  rateBp: number;
  dims: { l: number; w: number; h: number } | null;
  stock: { locationId: string; location: string; free: number; display: number }[];
};
type Cust = { id: string; name: string; phone: string; address?: string; stateCode?: string; gstin?: string };
type Line = {
  key: string;
  kind: "stock" | "custom" | "service";
  variantId: string | null;
  productId: string | null;
  description: string;
  qty: number;
  unit: string; // rupees as typed
  disc: string; // rupees as typed
  locationId: string;
  fromDisplay: boolean;
  specs: { l?: string; w?: string; h?: string; wood?: string; finish?: string; fabric?: string; notes?: string };
  rateBp: number;
  hint?: { suggested: number; floor: number; reasons: string[] };
};

const toPaise = (s: string) => {
  const v = Number(String(s).replace(/[₹,\s]/g, ""));
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : NaN;
};
let seq = 0;
const key = () => `l${++seq}`;

export function Composer(props: {
  mode: "quote" | "order";
  variants: VariantOpt[];
  lists: { woods: string[]; finishes: string[]; fabrics: string[] };
  defaultPriceMode: "inclusive" | "exclusive";
  maxDiscountPct: number | null;
  branchState: string;
  canAdvise: boolean;
  initial?: { customer: Cust | null; leadId?: string | null; reviseOf?: string; lines?: Omit<Line, "key">[]; priceMode?: "inclusive" | "exclusive"; notes?: string };
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [customer, setCustomer] = React.useState<Cust | null>(props.initial?.customer ?? null);
  const [lines, setLines] = React.useState<Line[]>(() => (props.initial?.lines ?? []).map((l) => ({ ...l, key: key() })));
  const [priceMode, setPriceMode] = React.useState(props.initial?.priceMode ?? props.defaultPriceMode);
  const [notes, setNotes] = React.useState(props.initial?.notes ?? "");
  const [validUntil, setValidUntil] = React.useState("");
  const [promised, setPromised] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [source, setSource] = React.useState<"showroom" | "phone" | "website" | "instagram">("showroom");
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState("");

  const intra = (customer?.stateCode ?? props.branchState) === props.branchState;
  const valid = lines.every((l) => Number.isFinite(toPaise(l.unit)) && Number.isFinite(toPaise(l.disc || "0")) && l.qty >= 1);
  const calc = valid && lines.length ? computeLines(lines.map((l) => ({ qty: l.qty, unitPrice: toPaise(l.unit), discount: toPaise(l.disc || "0"), rateBp: l.rateBp })), { mode: priceMode, intra }) : null;

  const update = (k: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  function addVariant(v: VariantOpt) {
    const best = [...v.stock].sort((a, b) => b.free - a.free)[0];
    const canStock = v.kind !== "made_to_order" && (best?.free ?? 0) > 0;
    setLines((ls) => [
      ...ls,
      {
        key: key(),
        kind: canStock ? "stock" : v.kind === "stock" ? "stock" : "custom",
        variantId: v.id,
        productId: v.productId,
        description: v.label,
        qty: 1,
        unit: String(v.price / 100),
        disc: "",
        locationId: canStock ? best.locationId : "",
        fromDisplay: false,
        specs: v.dims && !canStock ? { l: String(v.dims.l), w: String(v.dims.w), h: String(v.dims.h) } : {},
        rateBp: v.rateBp,
      },
    ]);
  }

  function addService() {
    setLines((ls) => [...ls, { key: key(), kind: "service", variantId: null, productId: null, description: "Installation / delivery charges", qty: 1, unit: "500", disc: "", locationId: "", fromDisplay: false, specs: {}, rateBp: 1800 }]);
  }

  async function advise(l: Line) {
    if (!l.productId) return;
    const r = await priceAdviceAction({ productId: l.productId, variantId: l.variantId, specs: { l: Number(l.specs.l) || undefined, w: Number(l.specs.w) || undefined, h: Number(l.specs.h) || undefined } });
    if (r.error) return toast.error(r.error);
    const d = r.data as { suggested: number; floor: number; reasons: string[] };
    update(l.key, { hint: d });
  }

  function payload(): DocPayload {
    return {
      customerId: customer?.id ?? "",
      leadId: props.initial?.leadId ?? null,
      priceMode,
      validUntil: validUntil || undefined,
      promisedDate: promised || undefined,
      deliveryAddress: address || undefined,
      notes,
      reviseOf: props.initial?.reviseOf,
      source,
      lines: lines.map((l) => ({
        kind: l.kind,
        variantId: l.variantId,
        productId: l.productId,
        description: l.description,
        qty: l.qty,
        unitPrice: toPaise(l.unit),
        discount: toPaise(l.disc || "0"),
        locationId: l.kind === "stock" ? l.locationId || null : null,
        fromDisplay: l.kind === "stock" ? l.fromDisplay : false,
        specs:
          l.kind === "custom"
            ? { l: Number(l.specs.l) || undefined, w: Number(l.specs.w) || undefined, h: Number(l.specs.h) || undefined, unit: "in", wood: l.specs.wood || undefined, finish: l.specs.finish || undefined, fabric: l.specs.fabric || undefined, notes: l.specs.notes || undefined }
            : undefined,
      })),
    };
  }

  function submit() {
    setError("");
    if (!customer) return setError("Choose or add the customer first.");
    if (!lines.length) return setError("Add at least one item.");
    if (!valid) return setError("Check the prices and quantities.");
    start(async () => {
      const r = await (props.mode === "quote" ? saveQuoteAction(payload()) : saveOrderAction(payload()));
      if (r.error) {
        setError(r.error);
        toast.error(r.error);
        return;
      }
      toast.success(r.message ?? "Saved");
      const id = (r.data as { id: string }).id;
      router.push(props.mode === "quote" ? `/quotes/${id}` : `/orders/${id}`);
    });
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <CustomerPicker value={customer} onChange={setCustomer} />
        <div className="rounded-xl border bg-white p-4 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Items</h2>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={addService} disabled={!hydrated}>
                <Plus /> Service / charges
              </Button>
            </div>
          </div>
          <ProductSearch variants={props.variants} onPick={addVariant} disabled={!hydrated} />
          <div className="mt-3 space-y-3" data-testid="composer-lines">
            {lines.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Search the catalogue above to add products. Custom sizes become made-to-order lines with a job card.</p>}
            {lines.map((l, i) => {
              const v = props.variants.find((x) => x.id === l.variantId);
              const gross = l.qty * toPaise(l.unit);
              const pct = gross > 0 ? Math.round((toPaise(l.disc || "0") / gross) * 1000) / 10 : 0;
              const overLimit = props.maxDiscountPct != null && pct > props.maxDiscountPct;
              const loc = v?.stock.find((s) => s.locationId === l.locationId);
              return (
                <div key={l.key} className="rounded-lg border p-3" data-testid="composer-line">
                  <div className="flex flex-wrap items-start gap-2">
                    <span className="mt-2 text-xs text-muted-foreground">{i + 1}.</span>
                    <Input aria-label="Description" className="min-w-[200px] flex-1" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} />
                    <NativeSelect aria-label="Line type" className="h-9 w-auto" value={l.kind} onChange={(e) => update(l.key, { kind: e.target.value as Line["kind"] })} disabled={!v && l.kind === "service"}>
                      {v && v.kind !== "made_to_order" && <option value="stock">From stock</option>}
                      {v && v.kind !== "stock" && <option value="custom">Made to order</option>}
                      {!v && <option value="service">Service</option>}
                    </NativeSelect>
                    <button type="button" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="rounded p-2 text-stone-500 hover:bg-stone-100">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="grid gap-1">
                      <Label className="text-xs">Qty</Label>
                      <Input inputMode="numeric" aria-label="Quantity" value={l.qty} onChange={(e) => update(l.key, { qty: Math.max(1, Math.min(999, Number(e.target.value.replace(/\D/g, "")) || 1)) })} />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">Price ₹ ({priceMode === "inclusive" ? "incl. GST" : "+ GST"})</Label>
                      <Input inputMode="decimal" aria-label="Unit price" value={l.unit} onChange={(e) => update(l.key, { unit: e.target.value })} aria-invalid={!Number.isFinite(toPaise(l.unit))} />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">Discount ₹ {pct > 0 && <span className={overLimit ? "text-red-600" : "text-muted-foreground"}>({pct}%)</span>}</Label>
                      <Input inputMode="decimal" aria-label="Discount" value={l.disc} placeholder="0" onChange={(e) => update(l.key, { disc: e.target.value })} aria-invalid={overLimit} />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-xs">GST</Label>
                      <p className="flex h-9 items-center text-sm">{l.rateBp / 100}%</p>
                    </div>
                  </div>
                  {l.kind === "stock" && v && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <NativeSelect aria-label="Stock location" className="h-9 w-auto" value={l.locationId} onChange={(e) => update(l.key, { locationId: e.target.value })}>
                        <option value="">Auto (showroom first)</option>
                        {v.stock.map((s) => (
                          <option key={s.locationId} value={s.locationId}>
                            {s.location}: {s.free} free{s.display ? `, ${s.display} display` : ""}
                          </option>
                        ))}
                      </NativeSelect>
                      {loc && loc.display > 0 && (
                        <label className="flex items-center gap-1.5 text-xs">
                          <input type="checkbox" checked={l.fromDisplay} onChange={(e) => update(l.key, { fromDisplay: e.target.checked })} /> Sell the display piece (as is)
                        </label>
                      )}
                      {v.stock.reduce((s, x) => s + x.free, 0) < l.qty && !l.fromDisplay && <span className="text-xs text-red-600">Not enough free stock: switch to made to order or transfer stock.</span>}
                    </div>
                  )}
                  {l.kind === "custom" && (
                    <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {(["l", "w", "h"] as const).map((d) => (
                        <div key={d} className="grid gap-1">
                          <Label className="text-xs">{d === "l" ? "Length" : d === "w" ? "Width" : "Height"} (in)</Label>
                          <Input inputMode="decimal" aria-label={`${d} inches`} value={l.specs[d] ?? ""} onChange={(e) => update(l.key, { specs: { ...l.specs, [d]: e.target.value }, hint: undefined })} />
                        </div>
                      ))}
                      <div className="grid gap-1">
                        <Label className="text-xs">Wood / board</Label>
                        <NativeSelect className="h-9" value={l.specs.wood ?? ""} onChange={(e) => update(l.key, { specs: { ...l.specs, wood: e.target.value } })}>
                          <option value="">—</option>
                          {props.lists.woods.map((w) => (
                            <option key={w}>{w}</option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="grid gap-1">
                        <Label className="text-xs">Finish</Label>
                        <NativeSelect className="h-9" value={l.specs.finish ?? ""} onChange={(e) => update(l.key, { specs: { ...l.specs, finish: e.target.value } })}>
                          <option value="">—</option>
                          {props.lists.finishes.map((w) => (
                            <option key={w}>{w}</option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="grid gap-1">
                        <Label className="text-xs">Fabric</Label>
                        <NativeSelect className="h-9" value={l.specs.fabric ?? ""} onChange={(e) => update(l.key, { specs: { ...l.specs, fabric: e.target.value } })}>
                          <option value="">—</option>
                          {props.lists.fabrics.map((w) => (
                            <option key={w}>{w}</option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="col-span-3 grid gap-1 sm:col-span-6">
                        <Label className="text-xs">Notes for the workshop</Label>
                        <Input value={l.specs.notes ?? ""} onChange={(e) => update(l.key, { specs: { ...l.specs, notes: e.target.value } })} placeholder="e.g. hydraulic storage, rounded corners" />
                      </div>
                      {props.canAdvise && (
                        <div className="col-span-3 sm:col-span-6">
                          <Button type="button" size="sm" variant="outline" onClick={() => advise(l)} disabled={!hydrated} data-testid="price-advice">
                            <Sparkles /> Suggest price from materials + labour
                          </Button>
                          {l.hint && (
                            <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900" data-testid="price-hint">
                              <p>
                                Suggested <b>{formatINR(l.hint.suggested)}</b> · floor {formatINR(l.hint.floor)}{" "}
                                <button type="button" className="ml-1 underline" onClick={() => update(l.key, { unit: String(l.hint!.suggested / 100) })}>
                                  Use it
                                </button>
                              </p>
                              <ul className="mt-1 list-disc pl-4">
                                {l.hint.reasons.map((r) => (
                                  <li key={r}>{r}</li>
                                ))}
                              </ul>
                              <p className="mt-1 text-[11px] opacity-80">Built-in costing engine (no AI model needed).</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {calc && <p className="mt-2 text-right text-xs text-muted-foreground">Line total {formatINR(calc.lines[i].amount)} (taxable {formatINR(calc.lines[i].taxable)} + GST {formatINR(calc.lines[i].tax)})</p>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <aside className="space-y-4">
        <div className="rounded-xl border bg-white p-4 shadow-xs xl:sticky xl:top-20">
          <h2 className="text-sm font-semibold">{props.mode === "quote" ? (props.initial?.reviseOf ? "Revision" : "Quotation") : "Order"} summary</h2>
          <div className="mt-3 grid gap-2 text-sm">
            <label className="flex items-center justify-between gap-2">
              <span>Prices</span>
              <NativeSelect className="h-8 w-auto" value={priceMode} onChange={(e) => setPriceMode(e.target.value as "inclusive" | "exclusive")} aria-label="Price mode">
                <option value="inclusive">include GST (MRP style)</option>
                <option value="exclusive">+ GST extra</option>
              </NativeSelect>
            </label>
            {props.mode === "quote" ? (
              <label className="grid gap-1">
                <span className="text-xs text-muted-foreground">Valid until (default from Settings)</span>
                <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} aria-label="Valid until" />
              </label>
            ) : (
              <>
                <label className="grid gap-1">
                  <span className="text-xs text-muted-foreground">Promised delivery date</span>
                  <Input type="date" value={promised} onChange={(e) => setPromised(e.target.value)} aria-label="Promised date" />
                </label>
                <label className="grid gap-1">
                  <span className="text-xs text-muted-foreground">Delivery address (default: customer address)</span>
                  <Input value={address} onChange={(e) => setAddress(e.target.value)} aria-label="Delivery address" />
                </label>
                <label className="grid gap-1">
                  <span className="text-xs text-muted-foreground">Source</span>
                  <NativeSelect value={source} onChange={(e) => setSource(e.target.value as typeof source)} aria-label="Source">
                    <option value="showroom">Showroom</option>
                    <option value="phone">Phone</option>
                    <option value="website">Website</option>
                    <option value="instagram">Instagram</option>
                  </NativeSelect>
                </label>
              </>
            )}
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">Notes (printed)</span>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Notes" />
            </label>
          </div>
          <dl className="mt-4 space-y-1 border-t pt-3 text-sm">
            <Row k="Items value" v={calc ? formatINR(calc.totals.subtotal) : "—"} />
            <Row k="Discount" v={calc ? `− ${formatINR(calc.totals.discount)}` : "—"} />
            <Row k="Taxable value" v={calc ? formatINR(calc.totals.taxable) : "—"} />
            {intra ? (
              <>
                <Row k="CGST" v={calc ? formatINR(calc.totals.cgst) : "—"} />
                <Row k="SGST" v={calc ? formatINR(calc.totals.sgst) : "—"} />
              </>
            ) : (
              <Row k="IGST (inter-state)" v={calc ? formatINR(calc.totals.igst) : "—"} />
            )}
            <div className="flex justify-between border-t pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd className="tabular" data-testid="composer-total">
                {calc ? formatINR(calc.totals.total) : "—"}
              </dd>
            </div>
          </dl>
          {props.maxDiscountPct != null && <p className="mt-2 text-xs text-muted-foreground">You can give up to {props.maxDiscountPct}% per line. More, or a price below the floor, needs the owner.</p>}
          {error && (
            <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}
          <Button className="mt-4 h-10 w-full" onClick={submit} disabled={pending || !hydrated} data-testid="composer-save">
            {pending ? <Loader2 className="animate-spin" /> : null}
            {props.mode === "quote" ? "Save quotation" : "Create order"}
          </Button>
        </div>
      </aside>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="tabular">{v}</dd>
    </div>
  );
}

function ProductSearch({ variants, onPick, disabled }: { variants: VariantOpt[]; onPick: (v: VariantOpt) => void; disabled: boolean }) {
  const [q, setQ] = React.useState("");
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = terms.length ? variants.filter((v) => terms.every((t) => `${v.label} ${v.sku} ${v.category}`.toLowerCase().includes(t))).slice(0, 8) : [];
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-stone-400" />
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search products: name, SKU or category (e.g. king bed walnut)"
        className="h-10 pl-8"
        aria-label="Search products"
        data-testid="product-search"
        disabled={disabled}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) {
            e.preventDefault();
            onPick(hits[0]);
            setQ("");
          }
        }}
      />
      {hits.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border bg-white shadow-lg" role="listbox">
          {hits.map((v) => {
            const free = v.stock.reduce((s, x) => s + x.free, 0);
            return (
              <li key={v.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-stone-50"
                  onClick={() => {
                    onPick(v);
                    setQ("");
                  }}
                  data-testid="product-hit"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{v.label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {v.sku} · {v.category} · {v.kind === "made_to_order" ? "made to order" : `${free} in stock`}
                    </span>
                  </span>
                  <span className="tabular shrink-0">{formatINR(v.price)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CustomerPicker({ value, onChange }: { value: Cust | null; onChange: (c: Cust | null) => void }) {
  const hydrated = useHydrated();
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<Cust[]>([]);
  const [adding, setAdding] = React.useState(false);
  const [form, setForm] = React.useState({ name: "", phone: "", address: "", pincode: "", gstin: "" });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const r = await searchCustomersAction(q);
      setHits((r.data as Cust[]) ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  if (value)
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border bg-white p-4 shadow-xs" data-testid="customer-chosen">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Customer</p>
          <p className="truncate font-medium">
            {value.name} · {value.phone}
          </p>
          {value.address && <p className="truncate text-xs text-muted-foreground">{value.address}</p>}
          {value.stateCode && value.stateCode !== "09" && <p className="text-xs text-amber-700">Other state: IGST applies</p>}
        </div>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          <X /> Change
        </Button>
      </div>
    );
  return (
    <div className="rounded-xl border bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Customer</h2>
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding((a) => !a)} disabled={!hydrated}>
          <UserPlus /> {adding ? "Search instead" : "New customer"}
        </Button>
      </div>
      {!adding ? (
        <div className="relative mt-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mobile number or name" aria-label="Search customer" data-testid="customer-search" disabled={!hydrated} />
          {q.trim().length >= 2 && hits.length > 0 && (
            <ul className="absolute z-20 mt-1 w-full rounded-lg border bg-white shadow-lg">
              {hits.map((c) => (
                <li key={c.id}>
                  <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-stone-50" onClick={() => onChange(c)} data-testid="customer-hit">
                    <span className="font-medium">{c.name}</span> · {c.phone}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Input placeholder="Name" aria-label="Customer name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="Mobile" inputMode="tel" aria-label="Customer mobile" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Input placeholder="Address" aria-label="Customer address" className="sm:col-span-2" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <Input placeholder="PIN code" inputMode="numeric" aria-label="PIN code" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
          <Input placeholder="GSTIN (business buyers)" aria-label="GSTIN" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} />
          <Button
            type="button"
            className={cn("sm:col-span-2")}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await quickCustomerAction(form);
              setBusy(false);
              if (r.error) return toast.error(r.error);
              onChange(r.data as Cust);
            }}
            data-testid="customer-save"
          >
            {busy && <Loader2 className="animate-spin" />} Save customer
          </Button>
        </div>
      )}
    </div>
  );
}
