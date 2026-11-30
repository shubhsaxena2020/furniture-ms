"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { X } from "lucide-react";
import { PhotoCapture } from "@/components/photo-capture";
import { productImageAction } from "@/actions/admin";

export function ProductPhotos({ productId, imageIds, canEdit }: { productId: string; imageIds: string[]; canEdit: boolean }) {
  const router = useRouter();
  const call = async (fileId: string, remove: boolean) => {
    const fd = new FormData();
    fd.set("productId", productId);
    fd.set("fileId", fileId);
    if (remove) fd.set("remove", "1");
    const r = await productImageAction({}, fd);
    if (r.error) toast.error(r.error);
    else router.refresh();
  };
  return (
    <div>
      <ul className="flex flex-wrap gap-2">
        {imageIds.map((id) => (
          <li key={id} className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/v1/images/${id}`} alt="Product photo" className="size-28 rounded-lg border object-cover" />
            {canEdit && (
              <button type="button" aria-label="Remove photo" className="absolute top-1 right-1 rounded-full bg-white/90 p-1 shadow" onClick={() => call(id, true)}>
                <X className="size-3.5" />
              </button>
            )}
          </li>
        ))}
        {imageIds.length === 0 && <li className="text-sm text-muted-foreground">No photos yet. The website shows a placeholder drawing.</li>}
      </ul>
      {canEdit && imageIds.length < 8 && (
        <div className="mt-3">
          <PhotoCapture kind="product" refType="product" refId={productId} label="Add photo" testId="product-photo-input" onUploaded={(id) => call(id, false)} />
        </div>
      )}
    </div>
  );
}
