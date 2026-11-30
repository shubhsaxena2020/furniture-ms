"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { PhotoCapture } from "@/components/photo-capture";
import { createTicketAction, proposeExchangeAction } from "@/actions/admin";

export function TicketForm({ customerId, items, issueTypes }: { customerId: string; items: { id: string; label: string }[]; issueTypes: string[] }) {
  const router = useRouter();
  const [photo, setPhoto] = React.useState("");
  return (
    <ActionForm action={createTicketAction} className="grid gap-3" onSuccess={(s) => router.push(`/service/${(s.data as { id: string }).id}`)}>
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="photoId" value={photo} />
      <SelectField label="Item bought from us" name="orderLineId" options={[{ value: "", label: "Other / not in our records" }, ...items.map((i) => ({ value: i.id, label: i.label }))]} />
      <Field label="Item (if not listed)" name="item" />
      <SelectField label="Problem" name="issueType" options={issueTypes.map((x) => ({ value: x, label: x }))} />
      <TextField label="Describe the problem" name="description" rows={3} required />
      <SelectField label="Priority" name="priority" defaultValue="normal" options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }]} />
      <div className="flex items-center gap-2">
        <PhotoCapture kind="ticket" refType="ticket" refId={customerId} label={photo ? "Photo added ✓" : "Add photo"} onUploaded={(id) => setPhoto(id)} />
      </div>
      <SubmitButton data-testid="save-ticket">Open ticket</SubmitButton>
    </ActionForm>
  );
}

export function ExchangeForm({ customerId, orders }: { customerId: string; orders: { id: string; label: string }[] }) {
  const [photo, setPhoto] = React.useState("");
  return (
    <ActionForm action={proposeExchangeAction} className="grid gap-3" resetOnSuccess>
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="photoId" value={photo} />
      <SelectField label="Against new order" name="orderId" options={[{ value: "", label: "Not yet (link later)" }, ...orders.map((o) => ({ value: o.id, label: o.label }))]} />
      <Field label="Old item" name="item" placeholder="e.g. 3-seater sofa, 8 years old" required />
      <SelectField label="Category" name="category" options={["sofa", "bed", "mattress", "wardrobe", "dining", "other"].map((x) => ({ value: x, label: x }))} />
      <SelectField label="Condition" name="condition" options={[{ value: "good", label: "Good (resellable)" }, { value: "fair", label: "Fair (needs refurbishing)" }, { value: "poor", label: "Poor (scrap)" }]} />
      <Field label="Age (years)" name="ageYears" type="number" defaultValue="5" />
      <Field label="Value offered ₹" name="offered" inputMode="decimal" required />
      <Field label="Notes" name="notes" />
      <PhotoCapture kind="exchange" refType="exchange" refId={customerId} label={photo ? "Photo added ✓" : "Photo of the old item"} onUploaded={(id) => setPhoto(id)} />
      <SubmitButton data-testid="propose-exchange">Propose exchange</SubmitButton>
    </ActionForm>
  );
}
