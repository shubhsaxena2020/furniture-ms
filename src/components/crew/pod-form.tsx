"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/form";
import { PhotoCapture } from "@/components/photo-capture";
import { useHydrated } from "@/components/use-hydrated";
import { formatINR } from "@/lib/money";
import { podAction, uploadImageAction } from "@/actions/ops";

/** Finger signature on a canvas (works with touch and mouse). */
function SignaturePad({ onChange }: { onChange: (empty: boolean, canvas: HTMLCanvasElement) => void }) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const dirty = React.useRef(false);
  React.useEffect(() => {
    const c = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
  }, []);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  return (
    <div>
      <canvas
        ref={ref}
        className="h-40 w-full touch-none rounded-lg border bg-white"
        aria-label="Customer signature pad"
        data-testid="signature-pad"
        onPointerDown={(e) => {
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = pos(e);
          const ctx = e.currentTarget.getContext("2d")!;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = pos(e);
          const ctx = e.currentTarget.getContext("2d")!;
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          if (!dirty.current) {
            dirty.current = true;
            onChange(false, e.currentTarget);
          }
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
      />
      <button
        type="button"
        className="mt-1 inline-flex items-center gap-1 text-xs underline"
        onClick={() => {
          const c = ref.current!;
          const ctx = c.getContext("2d")!;
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.restore();
          dirty.current = false;
          onChange(true, c);
        }}
      >
        <RotateCcw className="size-3" /> Clear
      </button>
    </div>
  );
}

export function PodForm({ deliveryId, collectAmount, defaultName, idemKey }: { deliveryId: string; collectAmount: number; defaultName: string; idemKey: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [photo, setPhoto] = React.useState<{ id: string; preview: string } | null>(null);
  const [sig, setSig] = React.useState<HTMLCanvasElement | null>(null);
  const [name, setName] = React.useState(defaultName);
  const [collected, setCollected] = React.useState(collectAmount > 0 ? String(collectAmount / 100) : "0");
  const [mode, setMode] = React.useState("cash");
  const [note, setNote] = React.useState("");
  const [busy, start] = React.useTransition();
  const [error, setError] = React.useState("");
  return (
    <div className="space-y-4">
      <div>
        <Label>1. Photo of the installed furniture</Label>
        <div className="mt-1 flex items-center gap-3">
          <PhotoCapture kind="pod_photo" refType="delivery" refId={deliveryId} label={photo ? "Retake photo" : "Take photo"} testId="pod-photo-input" onUploaded={(id, preview) => setPhoto({ id, preview })} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo && <img src={photo.preview} alt="Delivery photo preview" className="size-16 rounded-lg border object-cover" />}
        </div>
      </div>
      <div>
        <Label htmlFor="pod-name">2. Received by (name)</Label>
        <Input id="pod-name" className="mt-1 h-11" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <Label>3. Customer signature</Label>
        <div className="mt-1">
          <SignaturePad onChange={(empty, c) => setSig(empty ? null : c)} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor="pod-collected">4. Collected ₹ {collectAmount > 0 && <span className="text-xs text-muted-foreground">(due {formatINR(collectAmount)})</span>}</Label>
          <Input id="pod-collected" inputMode="decimal" className="mt-1 h-11" value={collected} onChange={(e) => setCollected(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="pod-mode">Mode</Label>
          <NativeSelect id="pod-mode" className="mt-1 h-11" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="cheque">Cheque</option>
          </NativeSelect>
        </div>
      </div>
      <div>
        <Label htmlFor="pod-note">Note (damage, extra work)</Label>
        <Input id="pod-note" className="mt-1 h-11" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <Button
        className="h-12 w-full text-base"
        disabled={busy || !hydrated}
        data-testid="pod-submit"
        onClick={() =>
          start(async () => {
            setError("");
            if (!photo) return setError("Take a photo first.");
            if (!sig) return setError("Ask the customer to sign.");
            if (name.trim().length < 2) return setError("Enter who received the goods.");
            const amount = Math.round(Number(collected || "0") * 100);
            if (!Number.isFinite(amount) || amount < 0) return setError("Enter the amount collected.");
            const up = await uploadImageAction({ dataUrl: sig.toDataURL("image/png"), kind: "signature", refType: "delivery", refId: deliveryId });
            if (up.error) return setError(up.error);
            const r = await podAction({ deliveryId, receivedBy: name, photoId: photo.id, signatureId: (up.data as { id: string }).id, collected: amount, collectedMode: amount > 0 ? (mode as "cash") : undefined, note, idemKey });
            if (r.error) return setError(r.error);
            toast.success("Delivered. Proof saved.");
            router.push("/m");
          })
        }
      >
        {busy && <Loader2 className="animate-spin" />} Complete delivery
      </Button>
    </div>
  );
}
