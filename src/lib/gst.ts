/**
 * GST maths (pure, integer paise). Furniture is mostly 18% (HSN 9401/9403/9404) with 5% for bamboo/
 * cane/rattan furniture, cotton quilts ≤ ₹2,500 and some boards (GST 2.0, from 22 Sep 2025).
 * - inclusive (showroom MRP style): taxable = round(gross × 10000 / (10000 + rate)), tax = gross − taxable
 * - exclusive (quoted "+ GST"):      tax = round(taxable × rate / 10000)
 * - intra-state → CGST + SGST (odd paisa to SGST); inter-state → IGST
 * - a document discount is allocated pro-rata to lines before tax (last line takes the remainder)
 */
export type PriceMode = "inclusive" | "exclusive";

export type LineIn = { qty: number; unitPrice: number; discount?: number; rateBp: number; hsn?: string };
export type LineOut = LineIn & { gross: number; discount: number; taxable: number; tax: number; cgst: number; sgst: number; igst: number; amount: number };
export type Totals = { subtotal: number; discount: number; taxable: number; tax: number; cgst: number; sgst: number; igst: number; total: number };

export function splitTax(tax: number, intra: boolean) {
  if (!intra) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.floor(tax / 2);
  return { cgst, sgst: tax - cgst, igst: 0 };
}

/** Allocate `amount` across `weights` proportionally; integer parts, remainder on the last non-zero weight. */
export function allocate(amount: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0 || amount === 0) return weights.map(() => 0);
  const out = weights.map((w) => Math.floor((amount * w) / sum));
  let rest = amount - out.reduce((s, x) => s + x, 0);
  for (let i = weights.length - 1; i >= 0 && rest !== 0; i--) {
    if (weights[i] > 0) {
      out[i] += rest;
      rest = 0;
    }
  }
  return out;
}

export function computeLines(lines: LineIn[], opts: { mode: PriceMode; intra: boolean; docDiscount?: number; composition?: boolean }): { lines: LineOut[]; totals: Totals } {
  const base = lines.map((l) => Math.max(0, l.qty * l.unitPrice - (l.discount ?? 0)));
  const docAlloc = allocate(Math.min(opts.docDiscount ?? 0, base.reduce((s, b) => s + b, 0)), base);
  const out: LineOut[] = lines.map((l, i) => {
    const gross = base[i] - docAlloc[i];
    const rate = opts.composition ? 0 : l.rateBp;
    let taxable: number;
    let tax: number;
    if (opts.mode === "inclusive") {
      taxable = Math.round((gross * 10000) / (10000 + rate));
      tax = gross - taxable;
    } else {
      taxable = gross;
      tax = Math.round((gross * rate) / 10000);
    }
    const s = splitTax(tax, opts.intra);
    return { ...l, gross: l.qty * l.unitPrice, discount: (l.discount ?? 0) + docAlloc[i], taxable, tax, ...s, amount: taxable + tax };
  });
  const sum = (k: keyof LineOut) => out.reduce((s, l) => s + (l[k] as number), 0);
  return {
    lines: out,
    totals: { subtotal: sum("gross"), discount: sum("discount"), taxable: sum("taxable"), tax: sum("tax"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), total: sum("amount") },
  };
}

/** Invoice round-off to the nearest rupee: returns the paise adjustment (−49…+50). */
export function roundOff(total: number): number {
  return Math.round(total / 100) * 100 - total;
}

export function hsnSummary(lines: Pick<LineOut, "hsn" | "rateBp" | "qty" | "taxable" | "cgst" | "sgst" | "igst">[]) {
  const m = new Map<string, { hsn: string; rateBp: number; qty: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const l of lines) {
    const k = `${l.hsn ?? ""}|${l.rateBp}`;
    const r = m.get(k) ?? { hsn: l.hsn ?? "", rateBp: l.rateBp, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    r.qty += l.qty;
    r.taxable += l.taxable;
    r.cgst += l.cgst;
    r.sgst += l.sgst;
    r.igst += l.igst;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rateBp - b.rateBp);
}

/** GSTIN: 2-digit state + PAN (10) + entity + Z + checksum. Format check only (no checksum maths). */
export const isValidGstin = (g: string) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g);

export const STATES: Record<string, string> = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan",
  "09": "Uttar Pradesh", "10": "Bihar", "19": "West Bengal", "20": "Jharkhand", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "27": "Maharashtra",
  "29": "Karnataka", "32": "Kerala", "33": "Tamil Nadu", "36": "Telangana", "37": "Andhra Pradesh",
};

/** E-way bill needed when the consignment value is over the threshold (₹50,000, Rule 138). */
export const ewayRequired = (invoiceValue: number, threshold: number) => invoiceValue > threshold;

/** Validity of an e-way bill for normal cargo: 1 day per 200 km or part (Rule 138(10), from 1 Jan 2021). */
export function ewayValidityDays(distanceKm: number): number {
  return Math.max(1, Math.ceil(Math.max(1, distanceKm) / 200));
}
