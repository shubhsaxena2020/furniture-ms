import QRCode from "qrcode";
import { formatINR } from "@/lib/money";
import { upiLink } from "@/lib/upi";

/** Dynamic UPI QR for an exact amount (server-rendered SVG; any UPI app can scan it). */
export async function UpiQr({ vpa, payee, amount, note, size = 160 }: { vpa: string; payee: string; amount: number; note: string; size?: number }) {
  const link = upiLink({ vpa, payee, amountPaise: amount, note });
  if (!link) return <p className="text-xs text-muted-foreground">Set a UPI ID in Settings to show a QR.</p>;
  const svg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return (
    <figure className="inline-block text-center" data-testid="upi-qr">
      <div style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption className="mt-1 text-xs text-muted-foreground">
        Scan to pay {formatINR(amount)} · {vpa}
      </figcaption>
    </figure>
  );
}
