import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { payments } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { inScope } from "@/lib/branch";
import { AutoPrint } from "@/components/auto-print";
import { ReceiptDoc } from "@/components/print-doc";

export const metadata = { title: "Print receipt" };

export default async function PrintReceipt({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("orders.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [p] = await db.select({ branchId: payments.branchId }).from(payments).where(eq(payments.id, id));
  if (!p || !inScope(user, p.branchId)) notFound();
  return (
    <div className="min-h-screen bg-white py-6">
      <AutoPrint />
      <ReceiptDoc db={db} paymentId={id} />
    </div>
  );
}
