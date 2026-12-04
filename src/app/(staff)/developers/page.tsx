import { ScrollRegion } from "@/components/scroll-region";
import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { apiKeys, API_SCOPES } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { openapi } from "@/lib/openapi";
import { fmtDateTime } from "@/lib/time";
import { baseUrl } from "@/lib/url";
import { InlineAction } from "@/components/form";
import { DataTable, PageHeader, Section, StatusBadge } from "@/components/kit";
import { ApiKeyForm } from "@/components/api-key-form";
import { revokeApiKeyAction } from "@/actions/admin";

export const metadata = { title: "Website API" };

export default async function Developers() {
  await requirePage("api.manage");
  const db = await getDb();
  const [keys, base] = await Promise.all([db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt)), baseUrl()]);
  const spec = openapi(base);
  const paths = Object.entries(spec.paths).flatMap(([p, ops]) => Object.entries(ops as Record<string, { summary: string; "x-scope"?: string }>).map(([m, o]) => ({ method: m.toUpperCase(), path: p, summary: o.summary, scope: o["x-scope"] ?? "public" })));
  return (
    <>
      <PageHeader title="Website API (v1)" description={<>For the future public store and partners. Base URL <code>{base}/api/v1</code> · OpenAPI <a className="underline" href="/api/v1/openapi.json">/api/v1/openapi.json</a></>} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Section title="Keys">
            <DataTable head={["Name", "Prefix", "Scopes", "Last used", "Status", ""]} empty="No keys yet.">
              {keys.map((k) => (
                <tr key={k.id}>
                  <td>{k.name}</td>
                  <td className="font-mono text-xs">fms_{k.prefix}_…</td>
                  <td className="text-xs">{k.scopes.join(", ")}</td>
                  <td className="text-xs">{fmtDateTime(k.lastUsedAt)}</td>
                  <td>
                    <StatusBadge status={k.active ? "active" : "revoked"} />
                  </td>
                  <td>{k.active && <InlineAction action={revokeApiKeyAction} fields={{ id: k.id }} label="Revoke" variant="ghost" confirm="Revoke this key? Apps using it stop working." />}</td>
                </tr>
              ))}
            </DataTable>
          </Section>
          <Section title="Endpoints">
            <DataTable head={["Method", "Path", "Scope", "What it does"]}>
              {paths.map((p) => (
                <tr key={p.method + p.path}>
                  <td className="font-mono text-xs">{p.method}</td>
                  <td className="font-mono text-xs">{p.path}</td>
                  <td className="text-xs">{p.scope}</td>
                  <td className="text-sm">{p.summary}</td>
                </tr>
              ))}
            </DataTable>
          </Section>
          <Section title="Rules">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>
                Auth: <code>Authorization: Bearer fms_&lt;prefix&gt;_&lt;secret&gt;</code>. Keys are stored as SHA-256 hashes; revoke any time.
              </li>
              <li>
                Every POST needs an <code>Idempotency-Key</code> header. Retrying with the same key and body returns the first response (<code>idempotent-replayed: true</code>); a different body returns 409.
              </li>
              <li>Money is integer paise; prices include GST (rate and HSN are returned). 120 requests per minute per key (429 + Retry-After).</li>
              <li>
                Orders reserve stock immediately; if a SKU cannot be supplied you get <code>409 out_of_stock</code> with what is available. Made-to-order SKUs open a workshop job card.
              </li>
              <li>Orders are unique by <code>external_ref</code> (your website order id): sending it twice returns the existing order.</li>
              <li>Errors: <code>{`{ "error": { "code", "message", "details" } }`}</code>.</li>
            </ul>
          </Section>
          <Section title="Example">
            <ScrollRegion as="pre" label="Example API requests" className="overflow-x-auto rounded-lg bg-stone-950 p-3 text-xs text-stone-100">{`curl -s ${base}/api/v1/products?category=beds&limit=5 \
  -H "Authorization: Bearer $FMS_KEY"

curl -s -X POST ${base}/api/v1/orders \
  -H "Authorization: Bearer $FMS_KEY" -H "Content-Type: application/json" \
  -H "Idempotency-Key: web-order-10045" \
  -d '{"external_ref":"WEB-10045","customer":{"name":"Test Buyer","phone":"9000100001","pincode":"208002"},
       "lines":[{"sku":"MT-001-01","qty":1}],
       "payment":{"mode":"upi","amount":1899900,"reference":"UTR123456789"}}'`}</ScrollRegion>
          </Section>
        </div>
        <Section title="Create a key">
          <ApiKeyForm scopes={API_SCOPES} />
        </Section>
      </div>
    </>
  );
}
