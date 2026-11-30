import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import QRCode from "qrcode";
import { getDb } from "@/db";
import { productVariants, products } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { AutoPrint } from "@/components/auto-print";

export const metadata = { title: "Price tags" };

/** Showroom price tags (A4, 8 per page) with a QR of the SKU: staff scan it with the phone camera to find the product. */
export default async function PriceTags({ params }: { params: Promise<{ productId: string }> }) {
  await requirePage("catalogue.view");
  const { productId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(productId)) notFound();
  const db = await getDb();
  const [p] = await db.select().from(products).where(eq(products.id, productId));
  if (!p) notFound();
  const [vars, brand] = await Promise.all([db.select().from(productVariants).where(eq(productVariants.productId, p.id)).orderBy(asc(productVariants.sku)), getSetting(db, "brand")]);
  const tags = await Promise.all(vars.map(async (v) => ({ v, svg: await QRCode.toString(v.sku, { type: "svg", margin: 0, errorCorrectionLevel: "M" }) })));
  return (
    <div className="min-h-screen bg-white p-6">
      <AutoPrint />
      <div className="doc mx-auto grid max-w-[800px] grid-cols-2 gap-4">
        {tags.map(({ v, svg }) => (
          <div key={v.id} className="flex gap-3 rounded-lg border-2 border-stone-800 p-3 [break-inside:avoid]" data-testid="price-tag">
            <div className="size-24 shrink-0" dangerouslySetInnerHTML={{ __html: svg }} />
            <div className="min-w-0">
              <p className="text-[10px] tracking-widest uppercase">{brand.shortName}</p>
              <p className="text-sm leading-tight font-bold">{p.name}</p>
              <p className="text-xs">{v.name}</p>
              {v.dims && (
                <p className="text-[11px] text-stone-600">
                  {v.dims.l} × {v.dims.w} × {v.dims.h} in
                </p>
              )}
              <p className="mt-1 text-lg font-bold">{formatINR(v.price)}</p>
              {v.mrp > v.price && <p className="text-[11px] text-stone-500 line-through">MRP {formatINR(v.mrp)}</p>}
              <p className="text-[10px]">
                incl. GST {p.taxRateBp / 100}% · {p.warrantyMonths ? `${p.warrantyMonths} months warranty` : ""} · {v.sku}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
