/**
 * Fictional DEMO catalogue for "Darukala Furniture", Kanpur. Names, prices and costs are realistic
 * for a tier-2 Indian city in 2026 but invented; no real brand or business is represented.
 * Prices are GST-inclusive (showroom MRP style), in rupees here and converted to paise by the seed.
 */

export type CatDef = { slug: string; name: string; hsn: string; rateBp: number; warranty: number; sort: number };
export const CATEGORIES: CatDef[] = [
  { slug: "sofas", name: "Sofas & recliners", hsn: "9401", rateBp: 1800, warranty: 36, sort: 1 },
  { slug: "beds", name: "Beds", hsn: "9403", rateBp: 1800, warranty: 60, sort: 2 },
  { slug: "wardrobes", name: "Wardrobes", hsn: "9403", rateBp: 1800, warranty: 36, sort: 3 },
  { slug: "dining", name: "Dining sets", hsn: "9403", rateBp: 1800, warranty: 36, sort: 4 },
  { slug: "office-chairs", name: "Office chairs", hsn: "9401", rateBp: 1800, warranty: 12, sort: 5 },
  { slug: "mattresses", name: "Mattresses", hsn: "9404", rateBp: 1800, warranty: 60, sort: 6 },
  { slug: "decor", name: "Decor & accents", hsn: "9403", rateBp: 1800, warranty: 6, sort: 7 },
  { slug: "custom", name: "Custom / made to order", hsn: "9403", rateBp: 1800, warranty: 12, sort: 8 },
];

export type MatDef = { code: string; name: string; kind: string; unit: string; cost: number; reorder: number; hsn: string; rateBp: number; supplier: number };
// cost in rupees per unit. supplier = index into SUPPLIERS.
export const MATERIALS: MatDef[] = [
  { code: "TMB-SHM", name: "Sheesham timber (seasoned)", kind: "timber", unit: "cft", cost: 2400, reorder: 40, hsn: "4407", rateBp: 1800, supplier: 0 },
  { code: "TMB-MNG", name: "Mango wood timber", kind: "timber", unit: "cft", cost: 1300, reorder: 30, hsn: "4407", rateBp: 1800, supplier: 0 },
  { code: "TMB-TEK", name: "Teak (sagwan) timber", kind: "timber", unit: "cft", cost: 4800, reorder: 10, hsn: "4407", rateBp: 1800, supplier: 0 },
  { code: "TMB-RBR", name: "Rubberwood timber", kind: "timber", unit: "cft", cost: 1100, reorder: 20, hsn: "4407", rateBp: 1800, supplier: 0 },
  { code: "PLY-BWP18", name: "BWP plywood 18 mm (8×4)", kind: "plywood", unit: "sheet", cost: 3400, reorder: 25, hsn: "4412", rateBp: 1800, supplier: 1 },
  { code: "PLY-MR18", name: "MR plywood 18 mm (8×4)", kind: "plywood", unit: "sheet", cost: 2300, reorder: 30, hsn: "4412", rateBp: 1800, supplier: 1 },
  { code: "PLY-MR12", name: "MR plywood 12 mm (8×4)", kind: "plywood", unit: "sheet", cost: 1800, reorder: 15, hsn: "4412", rateBp: 1800, supplier: 1 },
  { code: "PLY-6", name: "Plywood 6 mm back panel (8×4)", kind: "plywood", unit: "sheet", cost: 900, reorder: 20, hsn: "4412", rateBp: 1800, supplier: 1 },
  { code: "BRD-MDF18", name: "MDF board 18 mm (8×4)", kind: "board", unit: "sheet", cost: 1900, reorder: 15, hsn: "4411", rateBp: 1800, supplier: 1 },
  { code: "BRD-PB18", name: "Pre-lam particle board 18 mm (8×4)", kind: "board", unit: "sheet", cost: 1500, reorder: 20, hsn: "4410", rateBp: 1800, supplier: 1 },
  { code: "BRD-HMR18", name: "HDHMR board 18 mm (8×4)", kind: "board", unit: "sheet", cost: 2800, reorder: 10, hsn: "4410", rateBp: 1800, supplier: 1 },
  { code: "LAM-1MM", name: "Decorative laminate 1 mm (8×4)", kind: "laminate", unit: "sheet", cost: 1100, reorder: 30, hsn: "4823", rateBp: 1800, supplier: 2 },
  { code: "LAM-08", name: "Laminate 0.8 mm inner (8×4)", kind: "laminate", unit: "sheet", cost: 650, reorder: 20, hsn: "4823", rateBp: 1800, supplier: 2 },
  { code: "LAM-EDGE", name: "PVC edge band 22 mm", kind: "laminate", unit: "m", cost: 18, reorder: 300, hsn: "3921", rateBp: 1800, supplier: 2 },
  { code: "VNR-TEAK", name: "Teak veneer sheet (8×4)", kind: "veneer", unit: "sheet", cost: 2600, reorder: 6, hsn: "4408", rateBp: 1800, supplier: 2 },
  { code: "HW-HINGE", name: "Soft-close hinge", kind: "hardware", unit: "pair", cost: 220, reorder: 60, hsn: "8302", rateBp: 1800, supplier: 3 },
  { code: "HW-CHNL18", name: "Telescopic channel 18 in", kind: "hardware", unit: "pair", cost: 380, reorder: 40, hsn: "8302", rateBp: 1800, supplier: 3 },
  { code: "HW-HANDLE", name: "Brass-finish handle", kind: "hardware", unit: "pc", cost: 120, reorder: 80, hsn: "8302", rateBp: 1800, supplier: 3 },
  { code: "HW-LOCK", name: "Wardrobe lock", kind: "hardware", unit: "pc", cost: 180, reorder: 20, hsn: "8301", rateBp: 1800, supplier: 3 },
  { code: "HW-BEDLIFT", name: "Hydraulic bed lift set", kind: "hardware", unit: "set", cost: 2600, reorder: 6, hsn: "8302", rateBp: 1800, supplier: 3 },
  { code: "HW-SOFALEG", name: "Sofa legs (set of 4)", kind: "hardware", unit: "set", cost: 480, reorder: 15, hsn: "8302", rateBp: 1800, supplier: 3 },
  { code: "HW-SLIDE", name: "Sliding wardrobe track set", kind: "hardware", unit: "set", cost: 2200, reorder: 4, hsn: "8302", rateBp: 1800, supplier: 3 },
  { code: "HW-KIT", name: "Screws & fittings kit", kind: "hardware", unit: "set", cost: 150, reorder: 50, hsn: "7318", rateBp: 1800, supplier: 3 },
  { code: "HW-MIRROR", name: "Mirror glass 4 mm", kind: "hardware", unit: "sqft", cost: 110, reorder: 40, hsn: "7009", rateBp: 1800, supplier: 3 },
  { code: "HW-CASTOR", name: "Castor wheel", kind: "hardware", unit: "pc", cost: 90, reorder: 40, hsn: "8302", rateBp: 1800, supplier: 3 },
  { code: "FM-32D", name: "PU foam 32D sheet (72×36×4 in)", kind: "foam", unit: "sheet", cost: 1800, reorder: 10, hsn: "3921", rateBp: 1800, supplier: 4 },
  { code: "FM-40HR", name: "HR foam 40D sheet (72×36×4 in)", kind: "foam", unit: "sheet", cost: 2600, reorder: 8, hsn: "3921", rateBp: 1800, supplier: 4 },
  { code: "FM-FIBRE", name: "Polyester fibre filling", kind: "foam", unit: "kg", cost: 220, reorder: 30, hsn: "5503", rateBp: 500, supplier: 4 },
  { code: "FM-REBOND", name: "Rebonded foam sheet", kind: "foam", unit: "sheet", cost: 2100, reorder: 6, hsn: "3921", rateBp: 1800, supplier: 4 },
  { code: "FM-SPRING", name: "Pocket spring unit (queen)", kind: "foam", unit: "pc", cost: 3800, reorder: 4, hsn: "7320", rateBp: 1800, supplier: 4 },
  { code: "FB-VELVET", name: "Velvet upholstery fabric", kind: "fabric", unit: "m", cost: 420, reorder: 60, hsn: "5801", rateBp: 500, supplier: 5 },
  { code: "FB-LINEN", name: "Linen-look fabric", kind: "fabric", unit: "m", cost: 320, reorder: 60, hsn: "5407", rateBp: 500, supplier: 5 },
  { code: "FB-LTHR", name: "Leatherette", kind: "fabric", unit: "m", cost: 380, reorder: 40, hsn: "5903", rateBp: 500, supplier: 5 },
  { code: "FB-CHENILLE", name: "Chenille fabric", kind: "fabric", unit: "m", cost: 460, reorder: 30, hsn: "5801", rateBp: 500, supplier: 5 },
  { code: "FB-TICK", name: "Mattress ticking fabric", kind: "fabric", unit: "m", cost: 180, reorder: 50, hsn: "5407", rateBp: 500, supplier: 5 },
  { code: "PL-PU", name: "PU polish (2K)", kind: "polish", unit: "l", cost: 520, reorder: 25, hsn: "3208", rateBp: 1800, supplier: 6 },
  { code: "PL-MEL", name: "Melamine polish", kind: "polish", unit: "l", cost: 380, reorder: 15, hsn: "3208", rateBp: 1800, supplier: 6 },
  { code: "PL-DUCO", name: "Duco paint", kind: "polish", unit: "l", cost: 640, reorder: 10, hsn: "3208", rateBp: 1800, supplier: 6 },
  { code: "PL-THIN", name: "Thinner", kind: "polish", unit: "l", cost: 160, reorder: 30, hsn: "3814", rateBp: 1800, supplier: 6 },
  { code: "PL-FILL", name: "Wood filler / putty", kind: "polish", unit: "kg", cost: 180, reorder: 10, hsn: "3214", rateBp: 1800, supplier: 6 },
  { code: "PL-SAND", name: "Sandpaper sheet", kind: "polish", unit: "pc", cost: 12, reorder: 200, hsn: "6805", rateBp: 1800, supplier: 6 },
  { code: "AD-PVA", name: "PVA wood adhesive", kind: "adhesive", unit: "kg", cost: 320, reorder: 20, hsn: "3506", rateBp: 1800, supplier: 6 },
  { code: "AD-CONTACT", name: "Contact adhesive (foam/laminate)", kind: "adhesive", unit: "l", cost: 420, reorder: 12, hsn: "3506", rateBp: 1800, supplier: 6 },
  { code: "PK-BUBBLE", name: "Bubble wrap", kind: "packing", unit: "m", cost: 15, reorder: 200, hsn: "3920", rateBp: 1800, supplier: 7 },
  { code: "PK-CORR", name: "Corrugated sheet", kind: "packing", unit: "pc", cost: 45, reorder: 80, hsn: "4808", rateBp: 500, supplier: 7 },
];

export const SUPPLIERS = [
  { name: "Ganga Timber Traders (DEMO)", phone: "9000050001", kind: "material" as const, terms: 30 },
  { name: "Kanpur Ply & Board House (DEMO)", phone: "9000050002", kind: "material" as const, terms: 30 },
  { name: "Laminate Gallery Naveen Market (DEMO)", phone: "9000050003", kind: "material" as const, terms: 15 },
  { name: "Hardware Point Collectorganj (DEMO)", phone: "9000050004", kind: "material" as const, terms: 15 },
  { name: "Comfort Foam Industries (DEMO)", phone: "9000050005", kind: "material" as const, terms: 30 },
  { name: "Fabric Mandi Generalganj (DEMO)", phone: "9000050006", kind: "material" as const, terms: 15 },
  { name: "Paints & Polish Depot (DEMO)", phone: "9000050007", kind: "material" as const, terms: 15 },
  { name: "Packaging Solutions Dada Nagar (DEMO)", phone: "9000050008", kind: "material" as const, terms: 7 },
  { name: "Kirti Nagar Furniture Wholesale (DEMO, Delhi)", phone: "9000050009", kind: "finished" as const, terms: 45 },
  { name: "Seating Systems Noida (DEMO)", phone: "9000050010", kind: "finished" as const, terms: 30 },
  { name: "Neend Mattress Distributors (DEMO)", phone: "9000050011", kind: "finished" as const, terms: 30 },
  { name: "Saharanpur Woodcraft Wholesale (DEMO)", phone: "9000050012", kind: "finished" as const, terms: 45 },
];

/** BOM templates per category for the reference size (material code, qty, wastage %). */
export const BOM_TEMPLATES: Record<string, { code: string; qty: number; waste: number }[]> = {
  sofas: [
    { code: "TMB-RBR", qty: 3.5, waste: 15 }, { code: "PLY-MR12", qty: 1.5, waste: 10 }, { code: "FM-40HR", qty: 2, waste: 8 }, { code: "FM-32D", qty: 1, waste: 8 },
    { code: "FM-FIBRE", qty: 3, waste: 5 }, { code: "FB-VELVET", qty: 11, waste: 10 }, { code: "HW-SOFALEG", qty: 1, waste: 0 }, { code: "AD-CONTACT", qty: 1.2, waste: 5 }, { code: "HW-KIT", qty: 1, waste: 0 }, { code: "PK-BUBBLE", qty: 12, waste: 0 },
  ],
  beds: [
    { code: "TMB-SHM", qty: 9, waste: 20 }, { code: "PLY-MR18", qty: 2, waste: 10 }, { code: "HW-BEDLIFT", qty: 1, waste: 0 }, { code: "PL-PU", qty: 2.5, waste: 5 }, { code: "PL-THIN", qty: 2, waste: 0 },
    { code: "PL-SAND", qty: 25, waste: 0 }, { code: "PL-FILL", qty: 0.5, waste: 0 }, { code: "AD-PVA", qty: 1, waste: 5 }, { code: "HW-KIT", qty: 1, waste: 0 }, { code: "PK-CORR", qty: 6, waste: 0 },
  ],
  wardrobes: [
    { code: "PLY-MR18", qty: 6, waste: 12 }, { code: "PLY-6", qty: 2, waste: 10 }, { code: "LAM-1MM", qty: 5, waste: 12 }, { code: "LAM-08", qty: 5, waste: 12 }, { code: "LAM-EDGE", qty: 45, waste: 10 },
    { code: "HW-HINGE", qty: 6, waste: 0 }, { code: "HW-HANDLE", qty: 3, waste: 0 }, { code: "HW-LOCK", qty: 1, waste: 0 }, { code: "HW-CHNL18", qty: 2, waste: 0 }, { code: "AD-CONTACT", qty: 2, waste: 5 }, { code: "HW-KIT", qty: 2, waste: 0 },
  ],
  dining: [
    { code: "TMB-MNG", qty: 10, waste: 20 }, { code: "PL-PU", qty: 2, waste: 5 }, { code: "PL-THIN", qty: 1.5, waste: 0 }, { code: "PL-SAND", qty: 30, waste: 0 }, { code: "FB-LINEN", qty: 3, waste: 10 },
    { code: "FM-32D", qty: 1, waste: 8 }, { code: "AD-PVA", qty: 1.5, waste: 5 }, { code: "HW-KIT", qty: 2, waste: 0 }, { code: "PK-BUBBLE", qty: 15, waste: 0 },
  ],
  custom: [
    { code: "PLY-BWP18", qty: 4, waste: 12 }, { code: "LAM-1MM", qty: 3, waste: 12 }, { code: "LAM-EDGE", qty: 30, waste: 10 }, { code: "HW-HINGE", qty: 4, waste: 0 },
    { code: "HW-HANDLE", qty: 2, waste: 0 }, { code: "AD-CONTACT", qty: 1.5, waste: 5 }, { code: "HW-KIT", qty: 1, waste: 0 },
  ],
};

export const LABOUR_HOURS: Record<string, number> = { sofas: 22, beds: 26, wardrobes: 30, dining: 34, custom: 28, "office-chairs": 0, mattresses: 0, decor: 0 };

type V = { name: string; options: Record<string, string>; price: number; dims?: [number, number, number]; factor?: number };
export type ProdDef = { code: string; name: string; cat: string; kind: "stock" | "made_to_order" | "both"; desc: string; specs: [string, string][]; variants: V[]; hsn?: string; rateBp?: number; warranty?: number; lead?: number; tags?: string; buyIn?: boolean };

const places = ["Avadh", "Ganga", "Kanpur", "Bithoor", "Lucknowi", "Mughal", "Rajwada", "Nawab", "Shahi", "Chikan", "Yamuna", "Sarnath", "Rampur", "Jhansi", "Agra", "Banaras", "Allahabad", "Ayodhya", "Mathura", "Vrindavan", "Kashi", "Prayag", "Etawah", "Unnao"];

function sofas(): ProdDef[] {
  const types = [
    { t: "3-Seater Sofa", base: 32999, dims: [78, 34, 33] as [number, number, number] },
    { t: "L-Shape Sofa", base: 54999, dims: [96, 66, 33] as [number, number, number] },
    { t: "Sofa Set 3+1+1", base: 64999, dims: [78, 34, 33] as [number, number, number] },
    { t: "2-Seater Loveseat", base: 24999, dims: [56, 34, 33] as [number, number, number] },
    { t: "Chesterfield Sofa", base: 71999, dims: [84, 36, 30] as [number, number, number] },
    { t: "Recliner (1-Seater)", base: 28999, dims: [36, 38, 40] as [number, number, number] },
    { t: "Sofa-cum-Bed", base: 34999, dims: [74, 36, 32] as [number, number, number] },
    { t: "Wooden Sofa 3+2", base: 59999, dims: [80, 32, 34] as [number, number, number] },
  ];
  const out: ProdDef[] = [];
  for (let i = 0; i < 24; i++) {
    const ty = types[i % types.length];
    const fabrics = ["Velvet", "Linen look", "Leatherette", "Chenille"];
    const f1 = fabrics[i % 4], f2 = fabrics[(i + 1) % 4];
    const base = ty.base + (i % 5) * 2500;
    out.push({
      code: `SF-${String(i + 1).padStart(3, "0")}`,
      name: `${places[i]} ${ty.t}`,
      cat: "sofas",
      kind: "both",
      desc: `${ty.t} with a kiln-dried rubberwood frame, HR foam seats and fibre-filled back cushions. Made in our Panki workshop; also available in your size and fabric.`,
      specs: [["Frame", "Rubberwood, termite treated"], ["Seat foam", "40D HR + 32D PU"], ["Legs", "Solid wood, walnut finish"], ["Assembly", "Legs fitted at delivery"]],
      variants: [
        { name: f1, options: { fabric: f1, colour: ["Teal", "Grey", "Beige", "Mustard"][i % 4] }, price: base, dims: ty.dims },
        { name: f2, options: { fabric: f2, colour: ["Navy", "Rust", "Olive", "Ivory"][i % 4] }, price: base + (f2 === "Leatherette" || f2 === "Chenille" ? 3000 : 1500), dims: ty.dims },
      ],
      lead: 14,
      tags: i % 3 === 0 ? "bestseller" : "",
    });
  }
  return out;
}

function beds(): ProdDef[] {
  const styles = ["Panel Bed", "Hydraulic Storage Bed", "Carved Sheesham Bed", "Platform Bed", "Box Storage Bed", "Four-Poster Bed", "Upholstered Headboard Bed", "Kids Single Bed"];
  const out: ProdDef[] = [];
  for (let i = 0; i < 22; i++) {
    const st = styles[i % styles.length];
    const kids = st.startsWith("Kids");
    const base = kids ? 17999 : 29999 + (i % 6) * 4000 + (st.includes("Carved") || st.includes("Four") ? 18000 : 0);
    const wood = i % 3 === 2 ? "Mango wood" : "Sheesham (Indian rosewood)";
    out.push({
      code: `BD-${String(i + 1).padStart(3, "0")}`,
      name: `${places[(i + 5) % places.length]} ${st}`,
      cat: "beds",
      kind: "both",
      desc: `${st} in seasoned ${wood.toLowerCase()} with a hand-rubbed PU finish.${st.includes("Storage") ? " Hydraulic lift with full under-bed storage." : ""}`,
      specs: [["Wood", wood], ["Finish", "PU, 7-coat"], ["Mattress size", kids ? "72 × 36 in" : "Queen 78 × 60 / King 78 × 72 in"], ["Assembly", "On-site by our fitter (45 min)"]],
      variants: kids
        ? [{ name: "Single, Honey", options: { size: "Single", wood, finish: "Honey PU" }, price: base, dims: [78, 40, 36] }]
        : [
            { name: "Queen, Honey", options: { size: "Queen", wood, finish: "Honey PU" }, price: base, dims: [84, 66, 42] },
            { name: "King, Honey", options: { size: "King", wood, finish: "Honey PU" }, price: base + 4000, dims: [84, 78, 42], factor: 1.15 },
            ...(i % 2 === 0 ? [{ name: "King, Walnut", options: { size: "King", wood, finish: "Walnut PU" }, price: base + 5000, dims: [84, 78, 42] as [number, number, number], factor: 1.15 }] : []),
          ],
      lead: 18,
      tags: i % 4 === 1 ? "bestseller" : "",
    });
  }
  return out;
}

function wardrobes(): ProdDef[] {
  const t = [
    { n: "2-Door Wardrobe", p: 18999, d: [36, 22, 84] }, { n: "3-Door Wardrobe", p: 27999, d: [54, 22, 84] }, { n: "4-Door Wardrobe", p: 38999, d: [72, 22, 84] },
    { n: "Sliding Wardrobe", p: 46999, d: [72, 24, 84] }, { n: "Wardrobe with Mirror", p: 31999, d: [54, 22, 84] }, { n: "Sheesham Almirah", p: 52999, d: [48, 22, 78] },
  ];
  const out: ProdDef[] = [];
  for (let i = 0; i < 18; i++) {
    const x = t[i % t.length];
    const sheesham = x.n.includes("Sheesham");
    out.push({
      code: `WR-${String(i + 1).padStart(3, "0")}`,
      name: `${places[(i + 9) % places.length]} ${x.n}`,
      cat: "wardrobes",
      kind: "both",
      desc: sheesham ? "Solid sheesham almirah with brass-finish handles and a locker." : `${x.n} in MR plywood with a 1 mm laminate outside, soft-close hinges and a locker drawer.`,
      specs: [["Carcass", sheesham ? "Sheesham" : "MR plywood 18 mm"], ["Finish", sheesham ? "PU" : "1 mm laminate"], ["Hardware", "Soft-close hinges, telescopic channels"], ["Installation", "Assembled on site, wall-fixed"]],
      variants: [
        { name: sheesham ? "Honey" : "Frosty white", options: { finish: sheesham ? "Honey PU" : "Laminate (code)", colour: sheesham ? "Honey" : "Frosty white" }, price: x.p + (i % 3) * 2000, dims: x.d as [number, number, number] },
        { name: sheesham ? "Walnut" : "Walnut grain", options: { finish: sheesham ? "Walnut PU" : "Laminate (code)", colour: "Walnut" }, price: x.p + (i % 3) * 2000 + 1500, dims: x.d as [number, number, number] },
      ],
      lead: 15,
    });
  }
  return out;
}

function dining(): ProdDef[] {
  const t = [{ n: "4-Seater Dining Set", p: 21999, s: 4 }, { n: "6-Seater Dining Set", p: 34999, s: 6 }, { n: "8-Seater Dining Set", p: 58999, s: 8 }, { n: "Folding Dining Set", p: 19999, s: 4 }, { n: "Marble-Top Dining Set", p: 74999, s: 6 }, { n: "Bench Dining Set", p: 32999, s: 6 }];
  const out: ProdDef[] = [];
  for (let i = 0; i < 18; i++) {
    const x = t[i % t.length];
    const wood = i % 2 ? "Mango wood" : "Sheesham (Indian rosewood)";
    out.push({
      code: `DN-${String(i + 1).padStart(3, "0")}`,
      name: `${places[(i + 13) % places.length]} ${x.n}`,
      cat: "dining",
      kind: "both",
      desc: `${x.s}-seater dining set in ${wood.toLowerCase()}, cushioned chairs in linen-look fabric.`,
      specs: [["Wood", wood], ["Seats", String(x.s)], ["Table top", x.n.includes("Marble") ? "Indian marble 18 mm" : "Solid wood"], ["Chairs", `${x.s} cushioned`]],
      variants: [
        { name: "Honey", options: { wood, finish: "Honey PU" }, price: x.p + (i % 3) * 2000, dims: [x.s * 12 + 12, 36, 30], factor: x.s / 6 },
        { name: "Walnut", options: { wood, finish: "Walnut PU" }, price: x.p + (i % 3) * 2000 + 1500, dims: [x.s * 12 + 12, 36, 30], factor: x.s / 6 },
      ],
      lead: 16,
    });
  }
  return out;
}

function chairs(): ProdDef[] {
  const t = [["Ergo Mesh Chair", 6999], ["High-Back Executive Chair", 13999], ["Boss Leatherette Chair", 18999], ["Visitor Chair (set of 2)", 5999], ["Task Chair", 3999], ["Gaming Chair", 15999], ["Conference Chair", 7499], ["Revolving Study Chair", 4999]] as const;
  const out: ProdDef[] = [];
  for (let i = 0; i < 16; i++) {
    const [n, p] = t[i % t.length];
    out.push({
      code: `OC-${String(i + 1).padStart(3, "0")}`,
      name: `${["Kaam", "Daftar", "Seedha", "Aaram"][i % 4]} ${n}${i >= 8 ? " Pro" : ""}`,
      cat: "office-chairs",
      kind: "stock",
      desc: `${n} with class-3 gas lift, synchro-tilt mechanism and nylon base.`,
      specs: [["Gas lift", "Class 3"], ["Mechanism", "Synchro tilt with lock"], ["Base", "Nylon, 5 castors"], ["Max load", "110 kg"]],
      variants: [
        { name: "Black", options: { colour: "Black" }, price: p + (i >= 8 ? 2000 : 0) },
        ...(i % 2 === 0 ? [{ name: "Grey", options: { colour: "Grey" }, price: p + (i >= 8 ? 2000 : 0) }] : []),
      ],
      buyIn: true,
    });
  }
  return out;
}

function mattresses(): ProdDef[] {
  const t = [["Ortho Memory Foam", 18999], ["Pocket Spring", 24999], ["Bonded Foam", 9999], ["Natural Latex", 39999], ["Dual Comfort", 13999], ["Coir + Foam", 8999], ["Euro-Top Spring", 29999], ["Kids Foam", 6999]] as const;
  const out: ProdDef[] = [];
  for (let i = 0; i < 16; i++) {
    const [n, p] = t[i % t.length];
    const kids = n.startsWith("Kids");
    out.push({
      code: `MT-${String(i + 1).padStart(3, "0")}`,
      name: `${["Neend", "Sukoon", "Aaram"][i % 3]} ${n} Mattress${i >= 8 ? " (8 in)" : " (6 in)"}`,
      cat: "mattresses",
      kind: "stock",
      desc: `${n} mattress, ${i >= 8 ? "8" : "6"} inch, with a quilted knitted cover.`,
      specs: [["Thickness", i >= 8 ? "8 in" : "6 in"], ["Cover", "Knitted, quilted"], ["Firmness", ["Medium-firm", "Firm", "Medium"][i % 3]]],
      variants: kids
        ? [{ name: "Single 72×36", options: { size: "Single" }, price: p }]
        : [
            { name: "Queen 78×60", options: { size: "Queen" }, price: p + (i >= 8 ? 3000 : 0) },
            { name: "King 78×72", options: { size: "King" }, price: Math.round((p + (i >= 8 ? 3000 : 0)) * 1.18 / 100) * 100 - 1 },
          ],
      warranty: [60, 84, 36, 120, 60, 36, 84, 36][i % 8],
      buyIn: true,
    });
  }
  return out;
}

function decor(): ProdDef[] {
  const items: { n: string; p: number; hsn: string; rate: number; w: number }[] = [
    { n: "Cane Lounge Chair", p: 8999, hsn: "9403", rate: 500, w: 6 },
    { n: "Bamboo Book Shelf", p: 4999, hsn: "9403", rate: 500, w: 6 },
    { n: "Rattan Side Table", p: 3499, hsn: "9403", rate: 500, w: 6 },
    { n: "Cotton Jaipuri Quilt (Double)", p: 2299, hsn: "9404", rate: 500, w: 0 },
    { n: "Cotton Dohar (Single)", p: 1199, hsn: "9404", rate: 500, w: 0 },
    { n: "Velvet Cushion (set of 2)", p: 1499, hsn: "9404", rate: 1800, w: 0 },
    { n: "Wooden Floor Lamp", p: 5999, hsn: "9405", rate: 1800, w: 12 },
    { n: "Brass Table Lamp", p: 3299, hsn: "9405", rate: 1800, w: 12 },
    { n: "Sheesham Wall Shelf", p: 2499, hsn: "9403", rate: 1800, w: 6 },
    { n: "Carved Wooden Mirror Frame", p: 6999, hsn: "4414", rate: 1800, w: 6 },
    { n: "Mango Wood Coffee Table", p: 9999, hsn: "9403", rate: 1800, w: 12 },
    { n: "Nesting Tables (set of 3)", p: 7499, hsn: "9403", rate: 1800, w: 12 },
    { n: "Shoe Rack (3-tier)", p: 4499, hsn: "9403", rate: 1800, w: 12 },
    { n: "Pouffe Ottoman", p: 2999, hsn: "9404", rate: 1800, w: 6 },
    { n: "TV Unit (Sheesham)", p: 14999, hsn: "9403", rate: 1800, w: 12 },
    { n: "Console Table", p: 11999, hsn: "9403", rate: 1800, w: 12 },
    { n: "Bar Cabinet", p: 18999, hsn: "9403", rate: 1800, w: 12 },
    { n: "Study Table", p: 8499, hsn: "9403", rate: 1800, w: 12 },
    { n: "Jute Rug 5×7 ft", p: 3999, hsn: "5702", rate: 500, w: 0 },
    { n: "Bedside Table (pair)", p: 7999, hsn: "9403", rate: 1800, w: 12 },
  ];
  return items.map((x, i) => ({
    code: `DC-${String(i + 1).padStart(3, "0")}`,
    name: x.n,
    cat: "decor",
    kind: "stock" as const,
    desc: `${x.n}. GST ${x.rate / 100}% (HSN ${x.hsn}).`,
    specs: [["HSN", x.hsn], ["GST", `${x.rate / 100}%`]] as [string, string][],
    variants: [{ name: "Standard", options: {}, price: x.p }],
    hsn: x.hsn,
    rateBp: x.rate,
    warranty: x.w,
    buyIn: true,
  }));
}

function custom(): ProdDef[] {
  const items: [string, number, [number, number, number], string][] = [
    ["Custom Bed (solid wood)", 45000, [84, 72, 42], "Bed built to your size in sheesham, mango or teak; finish and headboard design of your choice."],
    ["Custom Wardrobe (ply + laminate)", 1800, [12, 24, 96], "Price per running foot (12 in wide, full height). BWP/MR ply, 1 mm laminate, soft-close hardware."],
    ["Modular Kitchen Cabinet", 1650, [12, 24, 34], "Price per running foot of base unit. BWP ply carcass, HDHMR shutters on request."],
    ["Custom Sofa", 38000, [84, 34, 33], "Sofa built to your measurements, foam density and fabric."],
    ["Custom TV Unit", 22000, [72, 16, 24], "Wall-mounted or floor TV unit with storage, laminate or veneer finish."],
    ["Custom Study Table", 16000, [48, 24, 30], "Study/work table with drawers and shelves sized for your room."],
    ["Custom Shoe Rack", 9000, [36, 14, 36], "Shoe cabinet with tilt-out shelves."],
    ["Custom Pooja Mandir", 26000, [30, 18, 60], "Carved mandir in sheesham or teak, with drawer and bell hooks."],
    ["Custom Bookshelf", 14000, [36, 12, 72], "Open or closed bookshelf to your wall size."],
    ["Custom Dressing Table", 19000, [36, 18, 66], "Dresser with mirror, drawers and jewellery tray."],
    ["Custom Dining Table", 32000, [72, 36, 30], "Table in your size and wood; chairs quoted separately."],
    ["Custom Office Workstation", 24000, [60, 30, 30], "Workstation with modesty panel, cable tray and pedestal."],
    ["Custom Bunk Bed (kids)", 42000, [78, 40, 64], "Bunk bed with safety rails, ladder and storage steps."],
    ["Custom Crockery Unit", 28000, [48, 16, 72], "Glass-shutter crockery unit with drawers."],
    ["Custom Wall Panelling", 650, [12, 1, 12], "Price per sq ft: veneer/laminate panelling with grooves."],
    ["Custom Piece (other)", 10000, [36, 18, 30], "Anything else: quoted from the material plan and labour."],
  ];
  return items.map(([n, p, d, desc], i) => ({
    code: `CU-${String(i + 1).padStart(3, "0")}`,
    name: n,
    cat: "custom",
    kind: "made_to_order" as const,
    desc,
    specs: [["Made to order", "Yes"], ["Typical lead time", "15-25 days"], ["Reference size", `${d[0]} × ${d[1]} × ${d[2]} in`]] as [string, string][],
    variants: [{ name: "Reference size", options: {}, price: p, dims: d, factor: n.includes("per") || p < 2000 ? 0.12 : 1 }],
    lead: 20,
    tags: "custom",
  }));
}

export function catalogue(): ProdDef[] {
  return [...sofas(), ...beds(), ...wardrobes(), ...dining(), ...chairs(), ...mattresses(), ...decor(), ...custom()];
}

export const FIRST = ["Aarav", "Vivaan", "Aditya", "Rohit", "Amit", "Sanjay", "Rakesh", "Manish", "Vikas", "Saurabh", "Ankur", "Gaurav", "Nitin", "Deepak", "Arjun", "Kunal", "Rahul", "Shivam", "Pankaj", "Ashish", "Priya", "Neha", "Pooja", "Anjali", "Kavita", "Shweta", "Ritu", "Sunita", "Meena", "Swati", "Divya", "Nidhi", "Shalini", "Rekha", "Archana", "Farhan", "Imran", "Sana", "Ayesha", "Zoya", "Harpreet", "Gurpreet", "Simran", "Mohit", "Varun", "Abhishek", "Tanya", "Sakshi", "Komal", "Ishaan"];
export const LAST = ["Agarwal", "Gupta", "Srivastava", "Tiwari", "Mishra", "Shukla", "Verma", "Yadav", "Singh", "Dixit", "Pandey", "Tripathi", "Bajpai", "Awasthi", "Saxena", "Kapoor", "Khanna", "Mehrotra", "Chaturvedi", "Rastogi", "Khan", "Siddiqui", "Ansari", "Kushwaha", "Maurya", "Nigam", "Bhatia", "Arora", "Malhotra", "Jaiswal"];
export const AREAS: [string, string][] = [
  ["Swaroop Nagar", "208002"], ["Kidwai Nagar", "208011"], ["Civil Lines", "208001"], ["Kakadeo", "208025"], ["Govind Nagar", "208006"], ["Shyam Nagar", "208013"],
  ["Kalyanpur", "208017"], ["Barra", "208027"], ["Arya Nagar", "208002"], ["Tilak Nagar", "208002"], ["Azad Nagar", "208002"], ["Panki", "208020"], ["Rawatpur", "208019"], ["Juhi", "208014"],
];
