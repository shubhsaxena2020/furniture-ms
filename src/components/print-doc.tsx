import { eq } from "drizzle-orm";
import type { Executor } from "@/db";
import { branches, customers, quoteLines, quotes, invoices, payments, orders } from "@/db/schema";
import { asc } from "drizzle-orm";
import { formatINR, rupeesInWords } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { STATES } from "@/lib/gst";
import { fmtDate, fmtDateTime } from "@/lib/time";
import { specText } from "@/components/doc-lines";
import { UpiQr } from "@/components/upi-qr";
import { MODE_LABEL } from "@/components/kit";

function Head({ brand, branch, title, number, date }: { brand: { name: string; legalName: string; phone: string; email: string }; branch: { name: string; address: string; city: string; pincode: string; gstin: string; phone: string; stateCode: string }; title: string; number: string; date: string }) {
  return (
    <header className="flex items-start justify-between gap-6 border-b-2 border-stone-900 pb-3">
      <div>
        <p className="text-xl font-bold">{brand.name}</p>
        <p className="text-xs">{brand.legalName}</p>
        <p className="text-xs">
          {branch.name}, {branch.address}, {branch.city} {branch.pincode}
        </p>
        <p className="text-xs">
          GSTIN {branch.gstin || "—"} · State {branch.stateCode} ({STATES[branch.stateCode] ?? ""}) · Ph {branch.phone || brand.phone}
        </p>
      </div>
      <div className="text-right">
        <p className="text-lg font-semibold tracking-wide uppercase">{title}</p>
        <p className="text-sm font-medium">{number}</p>
        <p className="text-xs">{date}</p>
      </div>
    </header>
  );
}

export async function QuoteDoc({ db, quoteId }: { db: Executor; quoteId: string }) {
  const [q] = await db.select().from(quotes).where(eq(quotes.id, quoteId));
  if (!q) return null;
  const [[c], [b], lines, { brand, billing }] = await Promise.all([
    db.select().from(customers).where(eq(customers.id, q.customerId)),
    db.select().from(branches).where(eq(branches.id, q.branchId)),
    db.select().from(quoteLines).where(eq(quoteLines.quoteId, q.id)).orderBy(asc(quoteLines.sort)),
    getSettings(db, ["brand", "billing"]),
  ]);
  return (
    <article className="doc mx-auto max-w-[800px] bg-white p-8 text-[13px] text-stone-900">
      <Head brand={brand} branch={b} title="Quotation" number={q.number} date={`${fmtDate(q.createdAt.toISOString().slice(0, 10))} · valid until ${fmtDate(q.validUntil)}`} />
      <section className="mt-3 text-sm">
        <p className="text-xs text-stone-500">To</p>
        <p className="font-medium">{c.name}</p>
        <p className="text-xs">
          {[c.address, c.city, c.pincode].filter(Boolean).join(", ")} · {c.phone}
          {c.gstin && ` · GSTIN ${c.gstin}`}
        </p>
      </section>
      <table className="mt-4 w-full border-collapse text-[12px]">
        <thead>
          <tr className="border-y border-stone-400 text-left">
            <th className="py-1">#</th>
            <th className="py-1">Item & specification</th>
            <th className="py-1">HSN</th>
            <th className="py-1 text-right">Qty</th>
            <th className="py-1 text-right">Rate</th>
            <th className="py-1 text-right">Disc.</th>
            <th className="py-1 text-right">GST</th>
            <th className="py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id} className="border-b border-stone-200 align-top">
              <td className="py-1">{i + 1}</td>
              <td className="py-1">
                {l.description}
                {specText(l.specs) && <span className="block text-[11px] text-stone-500">{specText(l.specs)}</span>}
                {l.kind === "custom" && <span className="block text-[11px] text-stone-500">Made to order</span>}
              </td>
              <td className="py-1">{l.hsn}</td>
              <td className="py-1 text-right">{l.qty}</td>
              <td className="py-1 text-right">{formatINR(l.unitPrice)}</td>
              <td className="py-1 text-right">{l.discount ? formatINR(l.discount) : ""}</td>
              <td className="py-1 text-right">{l.taxRateBp / 100}%</td>
              <td className="py-1 text-right">{formatINR(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex justify-between gap-6">
        <div className="text-xs">
          <p className="font-medium">Amount in words</p>
          <p>{rupeesInWords(q.total)}</p>
          <p className="mt-2 text-stone-500">Prices {q.priceMode === "inclusive" ? "include" : "exclude"} GST.</p>
        </div>
        <dl className="min-w-[220px] text-sm">
          <div className="flex justify-between"><dt>Taxable value</dt><dd>{formatINR(q.taxable)}</dd></div>
          <div className="flex justify-between"><dt>GST</dt><dd>{formatINR(q.taxTotal)}</dd></div>
          {q.discount > 0 && <div className="flex justify-between text-stone-500"><dt>You save</dt><dd>{formatINR(q.discount)}</dd></div>}
          <div className="mt-1 flex justify-between border-t border-stone-900 pt-1 text-base font-bold"><dt>Total</dt><dd>{formatINR(q.total)}</dd></div>
        </dl>
      </div>
      {q.notes && <p className="mt-3 text-xs">Note: {q.notes}</p>}
      <section className="mt-4 border-t pt-2 text-[11px] whitespace-pre-line text-stone-600">
        <p className="font-medium text-stone-800">Terms</p>
        {q.terms}
        {billing.bankDetails && <p className="mt-1">{billing.bankDetails}</p>}
      </section>
      <p className="mt-8 text-right text-xs">For {brand.name}</p>
    </article>
  );
}

export async function InvoiceDoc({ db, invoiceId }: { db: Executor; invoiceId: string }) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv) return null;
  const [[b], [o], { brand, billing }] = await Promise.all([
    db.select().from(branches).where(eq(branches.id, inv.branchId)),
    db.select({ number: orders.number, paid: orders.paid, total: orders.total }).from(orders).where(eq(orders.id, inv.orderId)),
    getSettings(db, ["brand", "billing"]),
  ]);
  const due = Math.max(0, inv.total - o.paid);
  return (
    <article className="doc mx-auto max-w-[800px] bg-white p-8 text-[13px] text-stone-900">
      {inv.status === "cancelled" && <p className="mb-2 rounded border border-red-400 p-1 text-center font-bold text-red-700">CANCELLED: {inv.cancelReason}</p>}
      <Head brand={brand} branch={b} title={inv.kind === "tax_invoice" ? "Tax invoice" : "Bill of supply"} number={inv.number} date={fmtDate(inv.invoiceDate)} />
      <section className="mt-3 grid grid-cols-2 gap-4 text-xs">
        <div>
          <p className="text-stone-500">Billed to</p>
          <p className="text-sm font-medium">{inv.buyerName}</p>
          <p>{inv.buyerAddress}</p>
          {inv.buyerGstin && <p>GSTIN {inv.buyerGstin}</p>}
        </div>
        <div className="text-right">
          <p>
            Place of supply: {inv.placeOfSupply} ({STATES[inv.placeOfSupply] ?? ""})
          </p>
          <p>Order {o.number}</p>
          {inv.ewayNo && (
            <p>
              E-way bill {inv.ewayNo} · {inv.vehicleNo} · valid till {fmtDate(inv.ewayValidUntil)}
            </p>
          )}
          <p>Reverse charge: No</p>
        </div>
      </section>
      <table className="mt-4 w-full border-collapse text-[12px]">
        <thead>
          <tr className="border-y border-stone-400 text-left">
            <th className="py-1">#</th>
            <th className="py-1">Description</th>
            <th className="py-1">HSN/SAC</th>
            <th className="py-1 text-right">Qty</th>
            <th className="py-1 text-right">Rate</th>
            <th className="py-1 text-right">Disc.</th>
            <th className="py-1 text-right">Taxable</th>
            <th className="py-1 text-right">GST</th>
            <th className="py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l, i) => (
            <tr key={i} className="border-b border-stone-200 align-top">
              <td className="py-1">{i + 1}</td>
              <td className="py-1">{l.description}</td>
              <td className="py-1">{l.hsn}</td>
              <td className="py-1 text-right">{l.qty}</td>
              <td className="py-1 text-right">{formatINR(l.unitPrice)}</td>
              <td className="py-1 text-right">{l.discount ? formatINR(l.discount) : ""}</td>
              <td className="py-1 text-right">{formatINR(l.taxable)}</td>
              <td className="py-1 text-right">{l.rateBp / 100}%</td>
              <td className="py-1 text-right">{formatINR(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="mt-3 w-full text-[11px]" data-testid="hsn-summary">
        <thead>
          <tr className="border-b text-left text-stone-500">
            <th>HSN</th>
            <th className="text-right">Rate</th>
            <th className="text-right">Taxable</th>
            {inv.intra ? (
              <>
                <th className="text-right">CGST</th>
                <th className="text-right">SGST</th>
              </>
            ) : (
              <th className="text-right">IGST</th>
            )}
          </tr>
        </thead>
        <tbody>
          {inv.hsnSummary.map((h) => (
            <tr key={`${h.hsn}-${h.rateBp}`}>
              <td>{h.hsn}</td>
              <td className="text-right">{h.rateBp / 100}%</td>
              <td className="text-right">{formatINR(h.taxable)}</td>
              {inv.intra ? (
                <>
                  <td className="text-right">{formatINR(h.cgst)}</td>
                  <td className="text-right">{formatINR(h.sgst)}</td>
                </>
              ) : (
                <td className="text-right">{formatINR(h.igst)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex justify-between gap-6">
        <div className="text-xs">
          <p className="font-medium">Amount in words</p>
          <p data-testid="amount-words">{rupeesInWords(inv.total)}</p>
          {due > 0 && inv.status === "issued" && (
            <div className="mt-3">
              <UpiQr vpa={b.upiId || billing.upiId} payee={billing.upiPayeeName} amount={due} note={`Invoice ${inv.number}`} size={110} />
            </div>
          )}
        </div>
        <dl className="min-w-[240px] text-sm">
          <div className="flex justify-between"><dt>Taxable value</dt><dd>{formatINR(inv.taxable)}</dd></div>
          {inv.intra ? (
            <>
              <div className="flex justify-between"><dt>CGST</dt><dd>{formatINR(inv.cgst)}</dd></div>
              <div className="flex justify-between"><dt>SGST</dt><dd>{formatINR(inv.sgst)}</dd></div>
            </>
          ) : (
            <div className="flex justify-between"><dt>IGST</dt><dd>{formatINR(inv.igst)}</dd></div>
          )}
          {inv.roundOff !== 0 && <div className="flex justify-between"><dt>Round off</dt><dd>{formatINR(inv.roundOff)}</dd></div>}
          <div className="mt-1 flex justify-between border-t border-stone-900 pt-1 text-base font-bold"><dt>Invoice total</dt><dd data-testid="invoice-total">{formatINR(inv.total)}</dd></div>
          <div className="flex justify-between text-xs"><dt>Received</dt><dd>{formatINR(Math.min(o.paid, inv.total))}</dd></div>
          <div className="flex justify-between text-xs font-semibold"><dt>Balance</dt><dd>{formatINR(due)}</dd></div>
        </dl>
      </div>
      <section className="mt-4 border-t pt-2 text-[11px] text-stone-600">
        <p>{billing.invoiceTerms}</p>
        {billing.bankDetails && <p className="mt-1">{billing.bankDetails}</p>}
      </section>
      <div className="mt-8 flex justify-between text-xs">
        <p>Customer signature</p>
        <p>For {brand.name} (authorised signatory)</p>
      </div>
    </article>
  );
}

export async function ReceiptDoc({ db, paymentId }: { db: Executor; paymentId: string }) {
  const [p] = await db.select().from(payments).where(eq(payments.id, paymentId));
  if (!p) return null;
  const [[b], [c], [o], { brand }] = await Promise.all([
    db.select().from(branches).where(eq(branches.id, p.branchId)),
    db.select().from(customers).where(eq(customers.id, p.customerId)),
    db.select().from(orders).where(eq(orders.id, p.orderId)),
    getSettings(db, ["brand"]),
  ]);
  return (
    <article className="doc mx-auto max-w-[640px] bg-white p-8 text-[13px] text-stone-900">
      <Head brand={brand} branch={b} title={p.kind === "refund" ? "Refund voucher" : p.kind === "advance" ? "Advance receipt" : "Payment receipt"} number={p.number} date={fmtDateTime(p.at)} />
      <p className="mt-4">
        {p.kind === "refund" ? "Refunded to" : "Received with thanks from"} <b>{c.name}</b> ({c.phone}) the sum of <b>{formatINR(p.amount)}</b> ({rupeesInWords(p.amount)}) by {MODE_LABEL[p.mode]}
        {p.reference && ` (ref. ${p.reference})`} against order <b>{o.number}</b>.
      </p>
      <p className="mt-2 text-xs text-stone-600">
        Order total {formatINR(o.total)} · paid to date {formatINR(o.paid)} · balance {formatINR(Math.max(0, o.total - o.paid))}
      </p>
      {p.kind === "advance" && <p className="mt-2 text-[11px] text-stone-500">Advance received against a future supply. The GST tax invoice is issued at delivery.</p>}
      <p className="mt-10 text-right text-xs">For {brand.name}</p>
    </article>
  );
}
