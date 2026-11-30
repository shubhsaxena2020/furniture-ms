import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { inScope } from "@/lib/branch";
import { AutoPrint } from "@/components/auto-print";
import { InvoiceDoc } from "@/components/print-doc";

export const metadata = { title: "Print invoice" };

export default async function PrintInvoice({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("orders.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [i] = await db.select({ branchId: invoices.branchId }).from(invoices).where(eq(invoices.id, id));
  if (!i || !inScope(user, i.branchId)) notFound();
  return (
    <div className="min-h-screen bg-white py-6">
      <AutoPrint />
      <InvoiceDoc db={db} invoiceId={id} />
    </div>
  );
}
