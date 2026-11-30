/** Costing and pricing maths (pure, integer paise). */

export type BomLine = { materialId: string; variantId: string | null; qty: number; wastageBp: number };
export type Dims = { l?: number; w?: number; h?: number };

/** Lines of a product BOM that apply to a variant: variant-specific lines + lines for all variants. */
export const bomFor = <T extends { variantId: string | null }>(lines: T[], variantId: string | null) => lines.filter((l) => !l.variantId || l.variantId === variantId);

/**
 * Size factor for a custom piece compared with the reference variant: ratio of the largest face
 * area (L × W, falling back to L × H) so a 6×7 ft bed needs more ply than a 5×6.5 ft one.
 * Clamped to 0.4-3 so a typo cannot explode the material plan.
 */
export function sizeFactor(custom: Dims | null | undefined, ref: Dims | null | undefined): number {
  if (!custom || !ref) return 1;
  const area = (d: Dims) => (d.l ?? 0) * (d.w || d.h || 0);
  const a = area(custom), b = area(ref);
  if (!(a > 0) || !(b > 0)) return 1;
  return Math.min(3, Math.max(0.4, Math.round((a / b) * 1000) / 1000));
}

/** Material quantities for `qty` pieces, including wastage, scaled by the size factor (3 decimals). */
export function explodeBom(lines: BomLine[], qty: number, factor = 1): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) {
    const q = l.qty * qty * factor * (1 + l.wastageBp / 10000);
    out.set(l.materialId, Math.round(((out.get(l.materialId) ?? 0) + q) * 1000) / 1000);
  }
  return out;
}

export type CostInput = { materials: { qty: number; unitCost: number }[]; labourHours: number; labourRate: number; overheadPct: number };

/** Material + labour + overhead → cost per piece (paise). */
export function costOf(i: CostInput) {
  const material = Math.round(i.materials.reduce((s, m) => s + m.qty * m.unitCost, 0));
  const labour = Math.round(i.labourHours * i.labourRate);
  const overhead = Math.round(((material + labour) * i.overheadPct) / 100);
  return { material, labour, overhead, total: material + labour + overhead };
}

export type MarginRule = { category: string; targetPct: number; floorPct: number };
export const ruleFor = (rules: MarginRule[], categorySlug: string) => rules.find((r) => r.category === categorySlug) ?? rules.find((r) => r.category === "*") ?? { category: "*", targetPct: 40, floorPct: 15 };

/** Shop-style price ending: round up to the next ₹100 below ₹10,000, else to the next ₹500 minus ₹1 (₹24,999). */
export function charmPrice(paise: number): number {
  const r = Math.ceil(paise / 100);
  if (r < 10_000) return Math.ceil(r / 100) * 100 * 100;
  return (Math.ceil((r + 1) / 500) * 500 - 1) * 100;
}

/**
 * GST-inclusive selling price from cost: price = cost × (1 + margin) × (1 + GST).
 * Margins are on cost (mark-up), as most showroom owners think about them.
 */
export function priceFromCost(costPaise: number, marginPct: number, rateBp: number): number {
  return Math.round(costPaise * (1 + marginPct / 100) * (1 + rateBp / 10000));
}

/** Floor price (inclusive of GST): selling below this needs the owner. */
export const floorPrice = (costPaise: number, floorPct: number, rateBp: number) => priceFromCost(costPaise, floorPct, rateBp);

/** Effective (net) mark-up on cost of a GST-inclusive price. */
export function markupPct(priceIncl: number, costPaise: number, rateBp: number): number {
  if (costPaise <= 0) return 0;
  const net = priceIncl / (1 + rateBp / 10000);
  return Math.round(((net - costPaise) / costPaise) * 1000) / 10;
}

export type QuoteHistoryPoint = { discountPct: number; won: boolean };

/**
 * Win chance by discount band from the shop's own quotes (Laplace-smoothed), so the suggestion
 * can say "quotes at 5-10% off were won 46% of the time here".
 */
export function winRateByBand(history: QuoteHistoryPoint[]) {
  const bands = [
    { label: "0-5%", lo: 0, hi: 5 },
    { label: "5-10%", lo: 5, hi: 10 },
    { label: "10-15%", lo: 10, hi: 15 },
    { label: "15%+", lo: 15, hi: 101 },
  ];
  return bands.map((b) => {
    const pts = history.filter((h) => h.discountPct >= b.lo && h.discountPct < b.hi);
    const won = pts.filter((p) => p.won).length;
    return { ...b, n: pts.length, winRate: Math.round(((won + 1) / (pts.length + 2)) * 100) };
  });
}
