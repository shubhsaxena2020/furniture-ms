import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { verifyShareToken } from "@/lib/sign";
import { InvoiceDoc } from "@/components/print-doc";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Invoice", robots: { index: false } };

/** Public, signed invoice link sent to the customer on WhatsApp. */
export default async function SharedInvoice({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = verifyShareToken("i", token);
  if (!id) notFound();
  const doc = await InvoiceDoc({ db: await getDb(), invoiceId: id });
  if (!doc) notFound();
  return (
    <div className="min-h-screen bg-stone-100 py-4 sm:py-8">
      <div className="no-print mx-auto mb-3 flex max-w-[800px] justify-end px-4">
        <PrintButton label="Save as PDF" />
      </div>
      <div className="overflow-x-auto px-2">{doc}</div>
    </div>
  );
}
