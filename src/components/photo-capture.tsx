"use client";

import * as React from "react";
import { toast } from "sonner";
import { Camera, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/components/use-hydrated";
import { uploadImageAction } from "@/actions/ops";

/** Downscales a photo in the browser (≤ 1280 px JPEG, ≤ ~350 KB) so uploads work on slow mobile data. */
export async function compressImage(file: Blob, maxSide = 1280): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  let q = 0.8;
  let url = canvas.toDataURL("image/jpeg", q);
  while (url.length * 0.75 > 350_000 && q > 0.35) {
    q -= 0.12;
    url = canvas.toDataURL("image/jpeg", q);
  }
  return url;
}

export function PhotoCapture({ kind, refType, refId, onUploaded, label = "Take / choose photo", testId }: { kind: "product" | "pod_photo" | "ticket" | "exchange" | "job"; refType: string; refId: string; onUploaded: (id: string, preview: string) => void; label?: string; testId?: string }) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const hydrated = useHydrated();
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        data-testid={testId}
        aria-label={label}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setBusy(true);
          try {
            const dataUrl = await compressImage(f);
            const r = await uploadImageAction({ dataUrl, kind, refType, refId });
            if (r.error) toast.error(r.error);
            else onUploaded((r.data as { id: string }).id, dataUrl);
          } catch {
            toast.error("Could not read that image.");
          } finally {
            setBusy(false);
            e.target.value = "";
          }
        }}
      />
      <Button type="button" variant="outline" onClick={() => ref.current?.click()} disabled={busy || !hydrated}>
        {busy ? <Loader2 className="animate-spin" /> : <Camera />} {label}
      </Button>
    </>
  );
}
