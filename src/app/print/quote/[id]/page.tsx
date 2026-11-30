import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { quotes } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { inScope } from "@/lib/branch";
import { AutoPrint } from "@/components/auto-print";
import { QuoteDoc } from "@/components/print-doc";

export const metadata = { title: "Print quotation" };

export default async function PrintQuote({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("quotes.manage");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [q] = await db.select({ branchId: quotes.branchId }).from(quotes).where(eq(quotes.id, id));
  if (!q || !inScope(user, q.branchId)) notFound();
  return (
    <div className="min-h-screen bg-white py-6">
      <AutoPrint />
      <QuoteDoc db={db} quoteId={id} />
    </div>
  );
}
