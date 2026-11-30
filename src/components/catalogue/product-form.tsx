import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { saveProductAction } from "@/actions/admin";
import type { products } from "@/db/schema";

type P = typeof products.$inferSelect;

export function ProductForm({ product, categories, disabled }: { product?: P; categories: { id: string; name: string; hsn: string; taxRateBp: number }[]; disabled?: boolean }) {
  return (
    <ActionForm action={saveProductAction} className="grid gap-3 sm:grid-cols-2">
      {product && <input type="hidden" name="id" value={product.id} />}
      <Field label="Code" name="code" defaultValue={product?.code} required disabled={disabled} hint="e.g. BD-023 (capital letters, digits, dashes)" />
      <Field label="Name" name="name" defaultValue={product?.name} required disabled={disabled} />
      <SelectField label="Category" name="categoryId" defaultValue={product?.categoryId} options={categories.map((c) => ({ value: c.id, label: `${c.name} (HSN ${c.hsn}, ${c.taxRateBp / 100}%)` }))} disabled={disabled} />
      <SelectField label="How it is sold" name="kind" defaultValue={product?.kind ?? "both"} options={[{ value: "stock", label: "From stock only" }, { value: "made_to_order", label: "Made to order only" }, { value: "both", label: "Stock + made to order" }]} disabled={disabled} />
      <Field label="HSN" name="hsn" defaultValue={product?.hsn ?? "9403"} required disabled={disabled} hint="9401 seats/sofas · 9403 other furniture · 9404 mattresses · 9405 lamps" />
      <SelectField label="GST rate" name="taxRateBp" defaultValue={String(product?.taxRateBp ?? 1800)} options={[{ value: "1800", label: "18% (most furniture, GST 2.0)" }, { value: "500", label: "5% (wholly bamboo/cane/rattan; cotton quilts ≤ ₹2,500)" }, { value: "0", label: "0% / exempt" }, { value: "4000", label: "40%" }]} disabled={disabled} />
      <Field label="Warranty (months)" name="warrantyMonths" type="number" defaultValue={product?.warrantyMonths ?? 12} disabled={disabled} />
      <Field label="Lead time for made to order (days)" name="leadDays" type="number" defaultValue={product?.leadDays ?? 0} disabled={disabled} />
      <Field label="Labour hours per piece" name="labourHours" type="number" step="0.5" defaultValue={product?.labourHours ?? 0} disabled={disabled} />
      <Field label="Tags" name="tags" defaultValue={product?.tags} disabled={disabled} hint="Comma separated, e.g. bestseller, storage" />
      <TextField label="Description (website)" name="description" defaultValue={product?.description} rows={3} className="sm:col-span-2" disabled={disabled} />
      <TextField label="Specifications (one per line, Name: value)" name="specs" defaultValue={product?.specs.map((s) => `${s.k}: ${s.v}`).join("\n")} rows={4} className="sm:col-span-2" disabled={disabled} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="published" defaultChecked={product?.published ?? true} disabled={disabled} /> Show on the website (API)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <select name="active" defaultValue={product?.active === false ? "off" : "on"} className="h-8 rounded border px-1" disabled={disabled} aria-label="Active">
          <option value="on">Active</option>
          <option value="off">Discontinued</option>
        </select>
      </label>
      {!disabled && (
        <SubmitButton className="w-fit" data-testid="save-product">
          Save product
        </SubmitButton>
      )}
    </ActionForm>
  );
}
