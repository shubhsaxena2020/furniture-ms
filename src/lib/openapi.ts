/** OpenAPI 3.1 description of the website API (served at /api/v1/openapi.json, rendered on /developers). */
export function openapi(server: string) {
  const err = { $ref: "#/components/schemas/Error" };
  const money = { type: "integer", description: "Amount in paise (₹1 = 100)" };
  const idem = { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8, maxLength: 80 }, description: "Same key + same body returns the stored response; a different body returns 409." };
  const resp = (desc: string, schema?: unknown) => ({ description: desc, content: { "application/json": { schema: schema ?? { type: "object" } } } });
  const errors = { "401": resp("Missing or invalid key", err), "403": resp("Key lacks the scope", err), "422": resp("Validation error or overpayment", err), "429": resp("Rate limited (120/min/key)", err) };
  return {
    openapi: "3.1.0",
    info: { title: "Furniture MS website API", version: "1.0.0", description: "Back-office API for the public furniture store: catalogue, stock, customers, orders, payments and enquiries. Money in paise; prices include GST." },
    servers: [{ url: `${server}/api/v1` }],
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "fms_<prefix>_<secret> created in Website API (owner only). Scopes: catalog:read, stock:read, customers:write, orders:read, orders:write, leads:write." } },
      schemas: {
        Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string", examples: ["out_of_stock", "unauthorized", "invalid_request", "idempotency_mismatch", "overpayment"] }, message: { type: "string" }, details: { type: "object" } } } } },
        Variant: { type: "object", properties: { id: { type: "string" }, sku: { type: "string" }, name: { type: "string" }, options: { type: "object" }, price: money, mrp: money, currency: { const: "INR" }, dims: { type: ["object", "null"] }, available: { type: "integer" }, made_to_order: { type: "boolean" } } },
        Product: { type: "object", properties: { id: { type: "string" }, code: { type: "string" }, slug: { type: "string" }, name: { type: "string" }, category: { type: "object" }, kind: { enum: ["stock", "made_to_order", "both"] }, description: { type: "string" }, specs: { type: "array" }, hsn: { type: "string" }, gst_rate: { type: "number" }, prices_include_gst: { const: true }, warranty_months: { type: "integer" }, lead_days: { type: "integer" }, images: { type: "array", items: { type: "string", format: "uri" } }, variants: { type: "array", items: { $ref: "#/components/schemas/Variant" } }, updated_at: { type: "string", format: "date-time" } } },
        Customer: { type: "object", required: ["name", "phone"], properties: { name: { type: "string" }, phone: { type: "string", description: "Indian mobile" }, email: { type: "string" }, address: { type: "string" }, city: { type: "string" }, pincode: { type: "string" }, state_code: { type: "string", description: "GST state code, e.g. 09" }, gstin: { type: "string" }, marketing_ok: { type: "boolean" } } },
        Order: { type: "object", properties: { id: { type: "string" }, number: { type: "string" }, external_ref: { type: "string" }, status: { enum: ["confirmed", "in_production", "ready", "partly_delivered", "delivered", "closed", "cancelled"] }, promised_date: { type: "string" }, totals: { type: "object", properties: { subtotal: money, discount: money, taxable: money, gst: money, total: money, paid: money, balance: money } }, lines: { type: "array" }, invoice: { type: ["object", "null"] }, deliveries: { type: "array" } } },
      },
    },
    paths: {
      "/categories": { get: { summary: "List categories", "x-scope": "catalog:read", responses: { "200": resp("Categories"), ...errors } } },
      "/products": { get: { summary: "List published products", "x-scope": "catalog:read", parameters: ["category", "q", "updated_since", "limit", "cursor"].map((n) => ({ name: n, in: "query", schema: { type: "string" } })), responses: { "200": resp("Page of products", { type: "object", properties: { data: { type: "array", items: { $ref: "#/components/schemas/Product" } }, next_cursor: { type: ["string", "null"] } } }), ...errors } } },
      "/products/{slug}": { get: { summary: "One product", "x-scope": "catalog:read", parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }], responses: { "200": resp("Product", { type: "object", properties: { data: { $ref: "#/components/schemas/Product" } } }), "404": resp("Not found", err), ...errors } } },
      "/stock": { get: { summary: "Availability by SKU", "x-scope": "stock:read", parameters: [{ name: "sku", in: "query", required: true, schema: { type: "string" }, description: "Comma-separated SKUs (max 100)" }], responses: { "200": resp("Availability"), ...errors } } },
      "/customers": { post: { summary: "Create or update a customer (by mobile)", "x-scope": "customers:write", parameters: [idem], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Customer" } } } }, responses: { "201": resp("Created"), "200": resp("Existing customer updated"), ...errors } } },
      "/orders": {
        post: {
          summary: "Place an order (reserves stock)",
          "x-scope": "orders:write",
          parameters: [idem],
          requestBody: { content: { "application/json": { schema: { type: "object", required: ["external_ref", "lines"], properties: { external_ref: { type: "string", description: "Website order id; unique" }, customer: { $ref: "#/components/schemas/Customer" }, customer_id: { type: "string" }, lines: { type: "array", items: { type: "object", properties: { sku: { type: "string" }, qty: { type: "integer" } } } }, delivery: { type: "object", properties: { address: { type: "string" }, pincode: { type: "string" }, preferred_date: { type: "string", format: "date" } } }, payment: { type: "object", properties: { mode: { enum: ["upi", "card", "bank"] }, amount: money, reference: { type: "string" } } }, notes: { type: "string" } } } } } },
          responses: { "201": resp("Order", { $ref: "#/components/schemas/Order" }), "200": resp("Same external_ref: existing order"), "409": resp("out_of_stock (details.items) or idempotency conflict", err), ...errors },
        },
      },
      "/orders/{id}": { get: { summary: "Order status, totals, invoice and deliveries", "x-scope": "orders:read", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": resp("Order", { type: "object", properties: { data: { $ref: "#/components/schemas/Order" } } }), "404": resp("Not found", err), ...errors } } },
      "/orders/{id}/payments": { post: { summary: "Record a gateway payment (no overpayment; idempotent per reference)", "x-scope": "orders:write", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }, idem], responses: { "201": resp("Receipt + order"), ...errors } } },
      "/orders/{id}/cancel": { post: { summary: "Cancel before delivery (releases stock)", "x-scope": "orders:write", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }, idem], responses: { "200": resp("Cancelled order"), ...errors } } },
      "/leads": { post: { summary: "Website / Instagram enquiry → lead (a repeat from a number with an open lead is added to that lead)", "x-scope": "leads:write", parameters: [idem], responses: { "201": resp("Lead created"), "200": resp("Added as a note to the number's open lead (existing: true)"), ...errors } } },
      "/images/{id}": { get: { summary: "Product photo (public, cacheable)", security: [], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Image" } } } },
    },
    "x-webhooks": { description: "Optional: POST to Settings → Website API → webhook URL with X-Signature: sha256=<HMAC-SHA256 of body with WEBHOOK_SECRET>.", events: ["order.created", "order.status_changed", "delivery.scheduled", "delivery.completed"] },
  };
}
