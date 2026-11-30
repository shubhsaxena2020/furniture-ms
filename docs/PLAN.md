# Furniture MS: build plan (Phase 2, DEFINING)

Back office for an Indian furniture business that runs a **showroom**, a **custom workshop** and **godown stock** (the hybrid model in [research/RESEARCH.md](../research/RESEARCH.md)). Fourth product in the family after Myra Clinic MS, Gym MS and Restaurant MS (same stack and conventions). It is also the **back office of the future public furniture store** (roadmap project 5): products, stock, orders and customers are exposed through a versioned, documented API with scoped keys.

Demo brand (fictional): **Darukala Furniture**, Kanpur. Two locations:
- **Mall Road Showroom** (`MRD`): display floor + small back store; sales, quotations, billing.
- **Panki Workshop & Godown** (`PNK`, Panki Industrial Area): carpentry workshop, raw-material store, finished-goods godown, dispatch of vehicles and fitters.

~150 products (sofas, beds, wardrobes, dining sets, office chairs, mattresses, decor, custom pieces), ~45 raw materials, staff for every role, 90 days of history.

## 1. Architecture

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16 App Router, React 19, Server Components + Server Actions, TypeScript strict | Same family; one deployable |
| UI | Tailwind v4 + shadcn/ui (Radix), lucide, server-rendered SVG charts, print CSS for A4 documents | Fast on cheap Android phones; no chart JS |
| DB | **Real Postgres everywhere**: interim free Prisma Postgres (`npx create-db`) → Supabase Mumbai; Docker Postgres 16 locally; CI Postgres service. **No in-memory fallback** (Gym MS lesson). PGlite only inside unit tests | Shared state across serverless instances |
| ORM | Drizzle ORM + drizzle-kit SQL migrations, postgres-js | Typed queries, reviewable SQL |
| Connections | `POSTGRES_URL` pooled (transaction mode, `prepare: false`) for the app, `POSTGRES_URL_NON_POOLING` direct for migrations, SSL required off-localhost, idle pool recycle | Proven in the family |
| Supabase exposure | RLS on every table with **no policies** + `REVOKE ALL` from `anon`/`authenticated` after every migration | Data API exposes nothing |
| Region | Vercel `bom1` | Next to Supabase ap-south-1 |
| Auth (staff) | Email or phone + password (bcrypt), signed JWT cookie bound to a revocable DB session, lockout | Workshop and delivery staff often have no email |
| Auth (API) | `Authorization: Bearer fms_<prefix>_<secret>` keys, stored as SHA-256 hashes, scopes per key, per-key rate limit, `Idempotency-Key` on every write, optional HMAC-signed outbound webhooks | Future web store and partners |
| Authorisation | One permission matrix (`lib/permissions.ts`) checked on every page, action and route; branch scoping for non-owners | Defence in depth |
| Files | Photos (proof of delivery, service tickets, exchange items, product images) downscaled in the browser (≤ 1280 px JPEG, ≤ 350 KB) and stored in a `files` table (bytea), served by an auth-checked route; product images are public through the API route with caching. Demo product images are generated SVG drawings | No paid storage; Supabase free DB holds 500 MB |
| Printing / PDF | A4 print layouts (quotation, tax invoice, delivery challan, job card, receipt) with "Save as PDF" from the browser print dialog; WhatsApp click-to-chat share with a signed public link to the quotation/invoice | No paid PDF service |
| AI | Deterministic/statistical engines; optional OpenAI-compatible model only with `AI_BASE_URL` + `AI_API_KEY` + `AI_MODEL`; every screen names the engine | Zero paid AI; no Vercel AI Gateway |
| Tenancy | One deployment + database per brand; many branches; catalogue shared; stock per location | White-label |

## 2. Roles and permissions

Roles: **owner, sales** (showroom), **workshop** (supervisor), **carpenter** (carpenter/fitter), **delivery** (driver/helper), **accounts**, **inventory** (store/godown keeper). Each non-owner user belongs to one branch (or all if unassigned).

| Capability | Owner | Sales | Workshop | Carpenter | Delivery | Accounts | Inventory |
|---|---|---|---|---|---|---|---|
| Dashboard (sales figures) | ✓ | own + branch | workshop KPIs | — | — | ✓ | stock KPIs |
| Catalogue view / edit, prices | ✓/✓ | ✓/— | ✓/— | — | — | ✓/— | ✓/— |
| BOM edit, material costs | ✓ | — | ✓ | — | — | — | ✓ |
| Leads & follow-ups | ✓ | ✓ | — | — | — | — | — |
| Customers view / edit | ✓ | ✓ | view | — | — | ✓ | — |
| Quotations create/send; discount ≤ limit / any | ✓/✓ | ✓/≤ limit | — | — | — | — | — |
| Orders create, convert quote | ✓ | ✓ | view | — | — | view | view |
| Cancel order / override price below floor | ✓ | — | — | — | — | — | — |
| Receive payments (advance/balance), refunds | ✓/✓ | ✓/— | — | — | collect on delivery | ✓/✓ | — |
| Invoices issue / cancel, e-way bill fields | ✓/✓ | ✓/— | — | — | — | ✓/✓ | — |
| Finance (EMI) cases, disbursal reconciliation | ✓ | create | — | — | — | ✓ | — |
| Exchange (old furniture) propose / approve value | ✓/✓ | ✓/— | — | — | pickup | — | dispose |
| Job cards create / move stages / log labour | ✓ | create from order | ✓ | own stages + labour | — | — | — |
| Material issue to job card / returns | ✓ | — | ✓ | — | — | — | ✓ |
| Stock view / adjust / transfer / display flags | ✓ | view | view | — | — | view | ✓ |
| Purchases & suppliers / supplier payments | ✓ | — | raise PO | — | — | ✓ | ✓ (receive) |
| Delivery schedule (plan) / crew app (POD) | ✓ | ✓/— | ✓/— | —/installations | —/✓ | view | ✓/— |
| Service tickets create / resolve | ✓ | ✓ | ✓ | assigned | — | — | — |
| Staff, commissions | ✓ | own commission | — | — | — | ✓ (commissions) | — |
| Reports + CSV / AI | ✓ | sales reports / lead AI + price | workshop + delay AI | — | — | ✓ / ask data | stock + dead stock |
| Settings / API keys / audit | ✓ | — | — | — | — | — | — |
| All branches | ✓ | own | own | own | own | ✓ | own |

## 3. Data model (Postgres; money = integer **paise**; tax = basis points; quantities of products are integers; material quantities `numeric(14,3)`; dates IST)

```
branches(id, code unique, name, kind[showroom|workshop|both], address, city, state_code, pincode, gstin, phone, invoice_prefix, upi_id, active)
locations(id, branch_id, code unique, name, kind[showroom|godown|workshop], sellable, active)           stock lives in locations
settings(key PK, value jsonb)                                                                              brand, billing, sales, workshop, delivery, ai, templates, seasons, finance, api, lists
counters(key PK, value)                                                                                    atomic numbering (quote/order/invoice/receipt/job/delivery per branch per FY)
users(id, name, email?, phone?, password_hash, role, branch_id?, active, commission_bp, labour_rate, session_version, failed_logins, locked_until, last_login_at)
user_sessions(id, user_id, ip, user_agent, created_at, last_seen_at, revoked_at)
files(id, kind, mime, bytes bytea, size, ref_type, ref_id, created_by, created_at)

categories(id, name, slug unique, parent_id?, hsn, tax_rate_bp, warranty_months, sort, active)
products(id, code unique, name, slug unique, category_id, kind[stock|made_to_order|both], description, specs jsonb [{k,v}], materials_note,
         hsn, tax_rate_bp, warranty_months, lead_days, labour_hours, base_price, mrp, image_ids jsonb, tags, published, active, created_at, updated_at)
product_variants(id, product_id, sku unique, name, options jsonb {size, wood, finish, fabric, colour}, price, mrp, avg_cost, dims jsonb {l,w,h,unit}, weight_kg, active)
materials(id, code unique, name, kind[timber|plywood|board|laminate|veneer|hardware|foam|fabric|polish|adhesive|packing|other], unit[cft|sheet|sqft|m|pc|pair|set|l|kg],
          avg_cost, reorder_level, hsn, tax_rate_bp, supplier_id?, active)
bom_lines(id, product_id, variant_id? (null = all variants), material_id, qty, wastage_bp, note)

stock(location_id, variant_id, on_hand ≥ 0, reserved ≥ 0, display ≥ 0, CHECK reserved + display ≤ on_hand)  PK(location_id, variant_id)
stock_moves(id, location_id, variant_id, qty ±, kind[opening|purchase|sale|return|transfer_out|transfer_in|adjust|production|exchange_in], unit_cost, ref_type, ref_id, note, by, at)
material_stock(location_id, material_id, qty)  PK
material_moves(id, location_id, material_id, qty ±, kind[opening|purchase|issue|return|adjust|transfer_out|transfer_in], unit_cost, ref_type, ref_id, note, by, at)
transfers(id, number, from_location_id, to_location_id, status[in_transit|received|cancelled], note, created_by, created_at, received_by, received_at)
transfer_lines(id, transfer_id, variant_id?, material_id?, qty, display)

customers(id, code unique, name, phone unique, alt_phone, email, address, city, pincode, state_code, gstin, source, tags, notes, marketing_ok, occasion_date, created_at)
leads(id, branch_id, customer_id?, name, phone, source[walk_in|phone|website|instagram|whatsapp|referral|justdial|other], interest, category_id?, budget,
      needed_by, stage[new|contacted|visited|quoted|negotiation|won|lost], owner_id, next_follow_up_at, last_contact_at, lost_reason, score, score_reasons jsonb, notes, created_at)
lead_activities(id, lead_id, kind[call|whatsapp|visit|note|quote|status], note, outcome, by, at)

quotes(id, number, revision, root_id, branch_id, customer_id, lead_id?, salesperson_id, status[draft|sent|accepted|rejected|expired|superseded|converted],
       valid_until, price_mode[exclusive|inclusive], subtotal, discount, taxable, tax_total, total, terms, notes, order_id?, created_at, sent_at)
quote_lines(id, quote_id, sort, kind[stock|custom|service], product_id?, variant_id?, description, specs jsonb, qty, unit_price, discount, hsn, tax_rate_bp,
            taxable, tax, amount, est_cost)
orders(id, number, branch_id, customer_id, quote_id?, salesperson_id, source[showroom|phone|website|instagram|api], external_ref?, status[confirmed|in_production|ready|
       partly_delivered|delivered|closed|cancelled], order_date, promised_date, price_mode, subtotal, discount, taxable, tax_total, total, paid, exchange_credit,
       place_of_supply (state code), delivery_address, delivery_pincode, notes, created_by, created_at, cancelled_reason)   UNIQUE(source, external_ref)
order_lines(id, order_id, sort, kind, product_id?, variant_id?, description, specs, qty, unit_price, discount, hsn, tax_rate_bp, taxable, tax, amount,
            location_id?, from_display, reserved, delivered, unit_cost, job_card_id?)
payments(id, number, branch_id, order_id, customer_id, kind[advance|balance|refund], mode[cash|upi|card|bank|cheque|finance|exchange], amount, reference,
         idem_key unique, delivery_id?, note, by, at)
finance_cases(id, order_id, partner, loan_ref, financed, down_payment, subvention_bp, tenure_months, status[applied|approved|disbursed|rejected], expected_on,
              disbursed_amount, disbursed_at, created_by, created_at)
invoices(id, number unique, branch_id, order_id, customer_id, invoice_date, kind[tax_invoice|bill_of_supply], buyer_name, buyer_gstin, buyer_address,
         place_of_supply, intra, lines jsonb (snapshot), taxable, cgst, sgst, igst, round_off, total, hsn_summary jsonb, eway_required, eway_no, eway_date,
         eway_valid_until, vehicle_no, transport_distance_km, status[issued|cancelled], cancel_reason, created_by, created_at)   UNIQUE(order_id) WHERE issued

job_cards(id, number, branch_id, order_id?, order_line_id?, product_id?, title, specs jsonb {l,w,h,unit,wood,finish,fabric,hardware,notes}, qty, stage, status[open|
          in_progress|on_hold|done|cancelled], priority[normal|urgent], promised_date, est_hours, est_material_cost, supervisor_id, started_at, completed_at, hold_reason, created_at)
job_stage_log(id, job_card_id, stage, entered_at, left_at, by)
job_materials(id, job_card_id, material_id, required, issued)                     BOM explosion at creation; issue/return updates `issued`
job_labour(id, job_card_id, user_id, work_date, hours, rate, amount, stage, note)

vehicles(id, branch_id, name, reg_no, capacity_note, active)
deliveries(id, number, branch_id, order_id?, kind[delivery|installation|pickup|service_visit], scheduled_date, slot, vehicle_id?, driver_id?, crew jsonb [userIds],
           address, pincode, contact_phone, status[scheduled|dispatched|delivered|failed|cancelled], collect_amount, collected, collected_mode, eway_no,
           pod_photo_id?, pod_signature_id?, received_by, delivered_at, failure_reason, notes, created_by, created_at)
delivery_lines(id, delivery_id, order_line_id, qty, location_id)

suppliers(id, name, phone, gstin, state_code, address, kind[material|finished|both], terms_days, active)
purchases(id, number, branch_id, supplier_id, location_id, status[ordered|partly_received|received|cancelled], order_date, expected_date, supplier_invoice,
          subtotal, tax, total, received_value, note, created_by)
purchase_lines(id, purchase_id, material_id?, variant_id?, qty, received, unit_cost, tax_rate_bp)
supplier_payments(id, supplier_id, amount, mode, reference, note, by, at)

service_tickets(id, number, branch_id, customer_id, order_id?, order_line_id?, item, issue_type, description, photo_ids jsonb, in_warranty, warranty_until,
                status[open|scheduled|in_progress|resolved|closed|rejected], priority, assigned_to?, visit_date, resolution, charge, created_by, created_at, resolved_at)
exchanges(id, number, branch_id, customer_id, order_id?, item, category, condition[good|fair|poor], age_years, photo_ids, offered, approved_value, approved_by,
          status[proposed|approved|picked_up|refurbishing|resold|scrapped|donated|cancelled], pickup_delivery_id?, disposal_value, disposed_at, notes, created_by, created_at)
commission_payouts(id, user_id, month, amount, note, paid_by, paid_at)
api_keys(id, name, prefix unique, hash, scopes jsonb, active, last_used_at, created_by, created_at, revoked_at)
api_idempotency(key, api_key_id, method, path, status, response jsonb, created_at)   PK(api_key_id, key)
audit_log(id, at, user_id, user_name, branch_id, action, entity, entity_id, details jsonb, ip)
ai_interactions(id, feature, engine[rules|llm], input_ref, output, latency_ms, user_id, at)
```

### Business rules (unit-tested)
- **Numbering**: per branch and financial year from atomic counters (`INSERT … ON CONFLICT DO UPDATE … RETURNING`) + unique indexes. Invoice `PREFIX/YY-YY/NNNNN` (≤ 16 chars, CGST Rule 46); quote `PREFIX-Q/YY-YY/NNNN` with revisions `…-R2`; orders `PREFIX-SO/YY-YY/NNNN`, receipts, job cards, deliveries likewise. Gap-free under parallel load (race-tested).
- **Prices and GST**: each line has HSN and rate (product → category default). Price mode per document: *inclusive* (showroom MRP style, default) extracts tax `taxable = round(gross × 10000 / (10000 + rate))`; *exclusive* adds it. Intra-state (place of supply = branch state) → CGST = SGST = tax/2 (odd paise to SGST); inter-state → IGST. Discount allocated pro-rata across lines before tax; round-off to the rupee on invoices.
- **Discount control**: sales staff up to `sales.maxDiscountPct`; any line below the **floor price** (cost × (1 + min margin)) needs the owner.
- **Stock reservation**: confirming an order reserves each stock line at a location with one atomic `UPDATE stock SET reserved = reserved + q WHERE on_hand − reserved − display ≥ q` (or from display pieces when chosen); 0 rows → "Only N left"; the last unit can be sold once (race-tested). Cancelling releases; dispatch converts reservation into a stock-out.
- **Payments**: order row locked (`FOR UPDATE`); `paid + amount ≤ total − exchange credit` (no overpayment); every payment form carries an idempotency key (unique) so double clicks/retries record once (race-tested). Refunds only by owner/accounts and never exceed paid. Finance: down payment is a normal payment; the financed amount is a receivable from the partner; on disbursal a `finance` payment is recorded and the subvention booked as cost.
- **Invoices**: one issued invoice per order (partial unique index); cancel (owner/accounts, reason) then re-issue keeps the cancelled number. `eway_required` when invoice value > `delivery.ewayThreshold` (₹50,000 default) and goods move; dispatch of such a delivery is blocked without an e-way bill number when `delivery.requireEway` is on.
- **Job cards**: created per custom order line (or manually for stock production); BOM exploded into `job_materials` (qty × (1 + wastage)); stages from settings (ordered list; can't skip without supervisor); moving to *Ready* on all job cards of an order marks the order ready; finished stock production adds stock.
- **Material issue**: `UPDATE material_stock SET qty = qty − x WHERE qty ≥ x` (unless negative stock allowed) inside the issuing transaction; two job cards drawing the last material: exactly one succeeds (race-tested); material moves in material-id order (no deadlocks).
- **Delivery**: dispatch requires all lines available (reserved stock or job card done), balance rule (`delivery.requireFullPayment` or collect-on-delivery amount), e-way bill when required; proof of delivery needs photo + signature + receiver name; failed delivery returns reservations untouched and needs a reason.
- **Warranty**: in warranty if the ticket date ≤ delivered date + product/category warranty months.
- **Exchange**: approved value becomes an `exchange` payment on the linked order (counts towards paid); pickup is scheduled on the delivery trip; disposal records recovered value.
- **Commission**: `commission_bp × taxable value` of delivered orders in the month (basis setting: delivered or fully paid), minus cancelled.

## 4. Pages

Staff (sidebar, branch switcher, role-filtered menu): `/dashboard` · `/leads` (+`/[id]`) · `/customers` (+`/[id]`) · `/quotes` (+`/new`, `/[id]`) · `/orders` (+`/new`, `/[id]`) · `/invoices` (+ print) · `/payments` (receipts, finance cases, receivables) · `/catalogue` (+`/new`, `/[id]` variants, specs, images, BOM, stock) · `/stock` (by location, display, transfers, adjustments, ageing) · `/materials` (+ BOM costs, issues) · `/workshop` (stage board, `/workshop/[id]` job card) · `/deliveries` (day/week board, vehicles, crews, `/deliveries/[id]`) · `/service` (+`/[id]`) · `/exchange` · `/purchases` (+ suppliers) · `/staff` (users, commissions) · `/reports` (+ CSV) · `/ai` · `/settings` · `/developers` (API keys, docs) · `/audit` · `/account`.

Phone screens (crew and carpenters): `/m` (my day: deliveries, installations, pickups, service visits, job cards) → `/m/d/[id]` (navigate, call, collect payment, proof of delivery with camera photo + signature) and `/m/j/[id]` (stage done, log hours).

Print: `/print/quote/[id]`, `/print/invoice/[id]`, `/print/challan/[id]`, `/print/job/[id]`, `/print/receipt/[id]`. Public signed share links: `/s/q/[token]` (quotation), `/s/i/[token]` (invoice) for WhatsApp.

Public API: `/api/v1/*` + `/api/v1/openapi.json`; `/api/health`.

## 5. AI features (no paid LLM)

| Feature | Built-in engine | Optional LLM |
|---|---|---|
| Quote & price suggestion | Cost = Σ BOM material qty × (1 + wastage) × current weighted-average cost + labour hours × labour rate + overhead %; margin rules by category (target and floor); for custom sizes the BOM scales by volume/area ratio vs the reference variant; win-rate of the shop's past quotes by discount band → suggested price, floor, expected win chance | Wording of the quote note |
| Dead-stock discount advisor | Per variant & location: FIFO age, days since last sale, 90-day sell-through vs category median → slow mover / dead stock; markdown ladder from settings bounded by cost + floor margin; display pieces get an extra step; tied-up value | — |
| Demand by season | Monthly seasonal index per category (history, smoothed with festival calendar priors from settings when history is short) × 90-day trend (capped) → next 3 months units and value; pre-season production/purchase plan vs stock | Narrative |
| Lead scoring + follow-up drafts | Points model: source conversion rate (from history), budget vs category price, needed-by urgency, engagement (visits, quotes, replies), recency decay, stage → 0-100 with reasons; next action; WhatsApp click-to-chat draft from templates in English/Hinglish | Polished draft |
| Workshop delay prediction | Per job card: remaining stages × historical stage durations (median & p80 per category) + carpenter queue load + material shortage (BOM vs stock) → predicted finish date, risk (low/medium/high) and the main reason | — |
| Ask your shop data | Intent matcher over aggregates (sales/margin by period, category, salesperson, top products, outstanding, finance receivables, overdue job cards, deliveries today, dead stock, leads by source, conversion) with numbers | LLM answers from an aggregated JSON only (no names/phones) |

Every AI screen shows the engine. With no LLM configured: *"No AI model is configured, so this uses the built-in statistical engine."* LLM calls are logged in `ai_interactions`.

## 6. E-commerce API contract (v1)

Base `https://<host>/api/v1`. JSON only. Auth: `Authorization: Bearer fms_<prefix>_<secret>` (created in **Developers**, shown once, stored hashed). Scopes: `catalog:read`, `stock:read`, `customers:write`, `orders:read`, `orders:write`, `leads:write`. Writes require `Idempotency-Key` (≤ 80 chars; the same key + body returns the stored response; a different body → 409). Rate limit 120 req/min per key (429 + `Retry-After`). Errors: `{ "error": { "code": "out_of_stock", "message": "…", "details": {…} } }`. Money is integer **paise** with `currency: "INR"`; prices are GST-inclusive with the rate and HSN given. Pagination `?limit=&cursor=`.

| Method & path | Scope | Purpose |
|---|---|---|
| `GET /categories` | catalog:read | Category tree with slugs |
| `GET /products?category=&q=&updated_since=&limit=&cursor=` | catalog:read | Published products with variants (sku, options, price, mrp, dims), specs, image URLs, HSN/GST rate, warranty, kind (stock / made-to-order), lead days |
| `GET /products/{slug}` | catalog:read | One product |
| `GET /stock?sku=a,b` | stock:read | Per SKU: `available` (sellable locations: on hand − reserved − display), `made_to_order`, `lead_days`, `ships_in_days` |
| `POST /customers` | customers:write | Upsert by phone (name, email, address, pincode, marketing consent) → `customer_id` |
| `POST /orders` | orders:write | `{ customer: {…} or customer_id, lines: [{sku, qty}], delivery: {address, pincode, preferred_date}, payment: {mode, amount, reference}, external_ref }` → reserves stock (409 `out_of_stock` with `available`), creates the order (source `website`), records the payment, returns totals with GST split. Idempotent by key and by `external_ref` |
| `GET /orders/{id}` | orders:read | Status, lines, paid/balance, invoice number, delivery schedule and status |
| `POST /orders/{id}/payments` | orders:write | Record a gateway capture (idempotent; no overpayment) |
| `POST /orders/{id}/cancel` | orders:write | Cancel before dispatch (releases stock) |
| `POST /leads` | leads:write | Website/Instagram enquiry → lead with source |
| `GET /openapi.json` | public | OpenAPI 3.1 description |

Outbound webhooks (optional, Settings → API): `order.status_changed`, `delivery.scheduled`, `delivery.completed`, signed `X-Signature: sha256=<hex HMAC of body>` with the webhook secret; fire-and-forget with one retry.

## 7. Security & privacy
bcrypt, httpOnly SameSite cookies, revocable sessions, lockout, rate limits (login, API keys, share links), zod on every input, CSP/HSTS/frame-deny, HMAC-signed share links, API keys hashed with prefixes for lookup, scopes checked per route, audit details without personal data, RLS deny-all, no secrets in git, CSV formula-injection guard, upload type/size checks (JPEG/PNG/WebP only, ≤ 400 KB after client compression, magic-byte check).

## 8. Test plan
- **Unit (Vitest, pure)**: GST maths (inclusive/exclusive, CGST/SGST odd paise, IGST, discount allocation across 5%/18% lines, round-off), FY + number formats ≤ 16 chars, HSN summary, e-way threshold, warranty dates, BOM explosion with wastage and size scaling, cost and price suggestion, markdown ladder, seasonal index, lead score, delay prediction, ask-data intents, permissions, API key hashing/scopes, idempotency hashing, share-link signatures, CSV guard.
- **Domain on PGlite (demo seed)**: quote → revision → convert; order with stock + custom lines (reservation, job card creation); payments (advance, balance, no overpay, refund rules, finance disbursal, exchange credit); invoice issue/cancel/re-issue + e-way flag; job card stages, BOM issue/return, labour, order ready; delivery dispatch rules (payment, e-way, availability), POD, failed delivery; transfers; purchases receive with weighted cost; service ticket warranty; commissions; API order flow incl. idempotency.
- **True-parallel races on real Postgres** (`TEST_DATABASE_URL`; Docker locally, service container in CI): 40 parallel invoice numbers and 40 quote numbers unique and gap-free; 12 buyers for the last unit → exactly one reservation; 8 parallel payments of the full balance → one; same idempotency key ×8 → one payment; two (and 10) job cards drawing the last material → exactly the available quantity issued, never negative; duplicate API orders with one key → one order.
- **E2E (Playwright)**: desktop (roles + forbidden sweep, quotation → convert → advance UPI → invoice print, custom order → job card through stages with material issue, delivery scheduling, purchases, stock transfer + display flag, service ticket, exchange, reports + CSV, AI engine notes, settings, API key create + `curl`-style call) and **phone (Pixel 7)** for sales (lead + quick quote) and delivery/fitter screens (POD with photo + signature).
- **CI**: lint, typecheck, unit + real-Postgres races, migrate + seed twice, build, E2E against `next start` on CI Postgres. Manual workflow runs E2E against production from GitHub's network.

## 9. Delivery phases
1 Finding ✓ → 2 Defining (this doc) → 3 Build (scaffold/schema → auth/shell → catalogue/stock → leads/customers/quotes → orders/payments/invoices → workshop/materials → deliveries/crew app → purchases/service/exchange → staff/commissions → reports/AI → API → settings/audit/seed) → 4 Testing → 5 Bug hunt (`docs/QA.md`) → 6 Comparison (`docs/COMPARISON.md`) + gaps → 7 Re-test (CI green, E2E on production). Commit and push after every step.
