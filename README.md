# Furniture MS

Back office for an Indian furniture business that runs a **showroom**, a **custom carpentry workshop** and **godown stock**: leads and follow-ups, quotations with revisions, sales orders that mix stock items and made-to-order pieces, advance/balance/EMI/exchange payments, GST tax invoices with HSN and e-way bill, workshop job cards with BOM material issue and labour, delivery & installation scheduling with a phone app for crews (photo + signature proof of delivery), warranty and service tickets, old-furniture exchange, purchases and suppliers, staff commissions, reports with CSV, an audit log and AI insights that need no paid model. Multi-branch and white-label (every business rule is in Settings).

It is also the **back office of the future public furniture store** (roadmap project 5): products, stock, customers, orders and enquiries are exposed through a versioned, documented API with scoped keys (`/api/v1`, OpenAPI at `/api/v1/openapi.json`).

Built for the **fictional** demo brand **Darukala Furniture**, Kanpur: **Mall Road Showroom** (`MRD`: showroom floor + back store) and **Panki Workshop & Godown** (`PNK`: workshop, raw-material store, finished-goods godown, vehicles and fitters). 150 products (sofas, beds, wardrobes, dining sets, office chairs, mattresses, decor, custom pieces), 45 raw materials with BOMs, 14 staff across every role, 90 days of history (≈350 leads, ≈195 quotations, ≈210 orders, ≈90 job cards, ≈180 deliveries and invoices, payments, ≈60 purchases, service tickets, exchanges, EMI cases).

- **Live:** https://furniture-ms-one.vercel.app (health: `/api/health`, region `bom1`). The shorter `furniture-ms.vercel.app` belongs to someone else on Vercel.
- **Repo:** https://github.com/shubhsaxena2020/furniture-ms (private)
- Research: [research/RESEARCH.md](research/RESEARCH.md) · Plan: [docs/PLAN.md](docs/PLAN.md) · QA and bug log: [docs/QA.md](docs/QA.md) · Competitor comparison: [docs/COMPARISON.md](docs/COMPARISON.md)
- Same family as [Restaurant MS](https://github.com/shubhsaxena2020/restaurant-ms), [Gym MS](https://github.com/shubhsaxena2020/gym-ms) and [Myra Clinic MS](https://github.com/shubhsaxena2020/myra-clinic-ms): Next.js App Router, TypeScript, Drizzle + postgres-js, Tailwind/shadcn, Playwright, GitHub Actions.

> All data on the live site is **fictional DEMO data** (customer and staff phones `90000…`, placeholder GSTIN `09AAAAA0000A1Z5`, placeholder UPI ID, vehicle numbers `UP78XX…`). Do not enter real customer data until the owner steps below are done.

## Demo logins

| Role | Login | Password | Lands on |
|---|---|---|---|
| Owner (all branches) | owner@darukala.demo | Owner@2026 | Dashboard: everything incl. settings, API keys, audit |
| Sales (Mall Road showroom) | sales@darukala.demo or mobile 9000020011 | Sales@2026 | Dashboard: leads, quotations, orders, payments, invoices, deliveries |
| Workshop supervisor (Panki) | workshop@darukala.demo | Workshop@2026 | Workshop job-card board |
| Carpenter / fitter (phone) | carpenter@darukala.demo or 9000030011 | Carpenter@2026 | “My work”: assigned job cards and installations |
| Delivery driver (phone) | driver@darukala.demo or 9000040011 | Delivery@2026 | “My work”: today's trips, proof of delivery |
| Accounts | accounts@darukala.demo | Accounts@2026 | Dashboard: payments, invoices, EMI reconciliation, refunds, commissions |
| Inventory / godown | inventory@darukala.demo | Inventory@2026 | Stock by location, transfers, materials, purchases |

Other demo staff (same password per role): `sales2@`, `sales3@` (Panki), `carpenter2@`, `carpenter3@`, `polish@`, `fitter@`, `driver2@` (all `…@darukala.demo`). Change every password (Staff & commissions → Edit) before real use.

## What's built

**Sell**
- **Leads & follow-ups**: walk-in, phone, website, Instagram, WhatsApp, referral, Justdial; stage pipeline, timeline of calls/visits/notes, next follow-up, lost reasons, lead score with reasons and the next best action, WhatsApp click-to-chat drafts (Hinglish templates).
- **Quotations**: stock items, made-to-order pieces with dimensions, wood, finish, fabric and workshop notes, service charges; GST per line (HSN-wise), price incl./excl. GST, validity, revisions (`…-R2`, old one superseded), A4 print / Save as PDF, signed public link for WhatsApp, convert to order without retyping.
- **Sales orders**: stock lines reserve a unit at a location immediately (the last unit can only be sold once), display pieces can be sold “as is”, made-to-order lines open a workshop job card with the BOM exploded for the custom size; promised date, delivery address, source.
- **Payments**: advance/balance receipts with UTR/reference, exact-amount **UPI QR**, no overpayment, idempotent forms (double taps record once), refunds by owner/accounts, **EMI/finance** cases (partner, tenure, subvention; disbursal credits the order, subvention booked as cost), **exchange credit** for old furniture, WhatsApp payment reminders.
- **GST invoices**: tax invoice (or bill of supply for composition), number `PREFIX/YY-YY/NNNNN` (≤ 16 chars), CGST+SGST or IGST by place of supply, HSN summary, round-off, amount in words, buyer GSTIN for B2B, **e-way bill** fields with the ₹50,000 rule and validity by distance, cancel and re-issue, sales register CSV for GSTR-1.

**Products & stock**
- **Catalogue**: 8 categories (HSN and GST defaults per GST 2.0), products with variants (size, wood, finish, fabric, colour, dimensions), specs, photos (compressed in the browser), BOM editor (variant-specific lines, wastage), cost estimate and mark-up, website publish flag.
- **Stock**: by location (showroom floor, back store, godown), reserved vs display vs free, adjustments with reasons, display flags, inter-location transfers (send → receive), FIFO ageing buckets, movement history.
- **Raw materials**: timber (cft), ply and boards (sheets), laminate, veneer, hardware, foam, fabric, polish, adhesive, packing; moving-average cost, reorder levels, issues and returns per job card.
- **Purchases & suppliers**: POs for materials or bought-in furniture, partial receipts into a location with weighted-average cost, supplier dues and payments.

**Operations**
- **Workshop**: stage board (design → cutting → frame → joinery → sanding → polish → upholstery → QC → ready; stages configurable), job card with spec, BOM required vs issued (variance), labour hours per carpenter at their rate, actual vs estimated cost, hold/resume, priority, printable job card; production runs for stock add finished pieces at actual cost.
- **Delivery & installation**: day board per vehicle, slots, driver and fitter, collect-on-delivery amount, dispatch blocked until the invoice (and e-way bill when needed) exists and custom pieces are finished, delivery challan, failed-trip reasons, pickups for exchanged furniture and service visits.
- **Crew phone app** (`/m`): today's and tomorrow's trips with call and map buttons, “start trip”, **proof of delivery: photo + finger signature + receiver's name**, cash/UPI collected at the door becomes a receipt; carpenters see their job cards, move stages and log hours.
- **Service & warranty**: complaint tickets against the item bought, warranty checked from the delivery date and the product's warranty months, photos, visits, resolution, charges only out of warranty.
- **Old furniture exchange**: value proposed by sales, approved by the owner, credited on the new order, picked up on the delivery trip, then refurbished/resold/scrapped/donated with the recovered value.

**Insights & admin**: dashboard by role, staff with commission % and labour rates, monthly commissions (delivered or fully-paid basis) with payouts, reports (sales, margin by category with actual job-card costs, top products, salespeople, leads by source and conversion, stock ageing and dead stock, workshop throughput and on-time, deliveries on time, GST by HSN) with CSV, settings for everything business-specific, audit log, multi-branch switcher, website API keys and docs.

**AI (no paid model needed)**: every engine is deterministic or statistical and every screen names the engine:
1. **Quote & price suggestion**: BOM × current moving-average material costs, scaled to the custom size, + labour + overhead → cost; margin rules (target and floor) → suggested quote; the shop's own quotation win-rates by discount band.
2. **Dead-stock / slow-mover discount advisor**: FIFO age, days since last sale, sell-through vs the category, markdown ladder from Settings, extra step for display pieces, never below the floor price.
3. **Demand by season**: monthly seasonal index per category from history blended with the wedding/Diwali calendar priors in Settings, × capped trend; 3-month forecast and the stock gap.
4. **Lead scoring & follow-up drafts**: source conversion rates, stage, budget vs typical price, urgency, engagement, recency decay → 0-100 with reasons and the next action; WhatsApp drafts.
5. **Workshop delay prediction**: remaining stages × historical stage durations (median and p80), queue, material shortages, holds → expected finish, risk and the main reason.
6. **Ask your shop data**: intent matcher (English + Hinglish) over live aggregates (sales, margins, dues, EMI, workshop, deliveries, dead stock, leads, conversion, salespeople, materials, service).
An OpenAI-compatible model is used **only** if `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` are set (for wording of “ask your data”); it receives aggregated figures only. The Vercel AI Gateway is not used (it needs a card on file).

## Website API (v1)

For the public store (roadmap project 5) and partners. Create keys in **Website API** (owner only; shown once, stored as SHA-256).

| Method & path | Scope | Purpose |
|---|---|---|
| `GET /api/v1/categories` | catalog:read | Categories with HSN, GST, warranty |
| `GET /api/v1/products?category=&q=&updated_since=&limit=&cursor=` | catalog:read | Published products, variants (SKU, options, price, MRP, dims, availability), specs, image URLs |
| `GET /api/v1/products/{slug}` | catalog:read | One product |
| `GET /api/v1/stock?sku=A,B` | stock:read | Free units, made-to-order flag, lead days |
| `POST /api/v1/customers` | customers:write | Upsert by mobile |
| `POST /api/v1/orders` | orders:write | Place an order: reserves stock (`409 out_of_stock` with what is left), made-to-order SKUs open job cards, optional gateway payment; unique by `external_ref` |
| `GET /api/v1/orders/{id}` | orders:read | Status, totals with GST, invoice, deliveries |
| `POST /api/v1/orders/{id}/payments` | orders:write | Record a gateway capture (no overpayment) |
| `POST /api/v1/orders/{id}/cancel` | orders:write | Cancel before delivery (releases stock) |
| `POST /api/v1/leads` | leads:write | Website / Instagram enquiry |
| `GET /api/v1/images/{id}` | public | Product photo (immutable cache) |
| `GET /api/v1/openapi.json` | public | OpenAPI 3.1 |

Rules: `Authorization: Bearer fms_<prefix>_<secret>`; every POST needs `Idempotency-Key` (same key + body → stored response with `idempotent-replayed: true`, different body → 409); money in integer paise, prices include GST; 120 requests/min/key; errors `{ "error": { "code", "message", "details" } }`. Optional signed webhooks (`order.created`, `order.status_changed`, `delivery.scheduled`, `delivery.completed`) to the URL in Settings → Website API, header `X-Signature: sha256=<HMAC of the body with WEBHOOK_SECRET>`.

## Run locally

```bash
npm install
docker run -d --name fms-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=furniture -p 55433:5432 postgres:16
echo "DATABASE_URL=postgres://postgres:postgres@localhost:55433/furniture" >> .env.local
npm run db:migrate && npm run db:seed        # seed skips if users exist; SEED_DAYS=90 by default
npm run dev                                  # http://localhost:3000
npm test                                     # unit tests; add TEST_DATABASE_URL=postgres://… (separate DB) for the real-Postgres race tests
npm run build && npx next start -p 3217
E2E_BASE_URL=http://localhost:3217 npm run test:e2e   # Playwright, desktop + Pixel 7
```

There is **no in-memory fallback**: without a database the data layer refuses to start and `/api/health` returns 503. After changing `src/db/schema.ts`: `npm run db:generate`.

## Tests

- `npm test`: 66 unit tests (Vitest): GST maths, numbering, costing and all six AI engines, permissions, signing and API keys; domain flows on PGlite (quotations and revisions, orders with stock + custom lines, display pieces, workshop stages, material issue/return, labour, stock production, transfers, purchases with weighted cost, payments/refunds/EMI/exchange, invoices incl. IGST and e-way, delivery rules and proof of delivery, warranty, leads, API orders, AI on live data); and **true-parallel races on a real Postgres** when `TEST_DATABASE_URL` is set (invoice and quotation numbering, the last unit, 8 simultaneous full payments, the same payment ×8, two and ten job cards drawing the last material, parallel invoice issue, website order retries).
- `npm run test:e2e`: 33 Playwright tests, desktop and Pixel 7 (sales staff phone, driver proof of delivery with photo + signature, carpenter).
- CI on every push: lint, typecheck, unit + races on a Postgres service, migrate + seed twice, build, E2E against `next start`. A manual workflow (“E2E against production”) runs the suite against the live site from GitHub's network.
- `node scripts/perf-nav.mjs <url>`: page-load timings as the demo owner.

## Environment variables

| Name | Needed | Purpose |
|---|---|---|
| `AUTH_SECRET` | yes | ≥ 32 chars; signs sessions and share links |
| `POSTGRES_URL` | set by the Supabase integration | Pooled **transaction-mode** URL (:6543) used by the app (`prepare: false`, SSL enforced) |
| `POSTGRES_URL_NON_POOLING` | set by the Supabase integration | Direct URL (:5432) for migrations and seed |
| `DATABASE_URL` / `MIGRATE_DATABASE_URL` | optional | Override the two above (the interim Prisma Postgres uses `DATABASE_URL`) |
| `DB_POOL_MAX` | optional | Connections per server instance (production: 3) |
| `WEBHOOK_SECRET` | for webhooks | HMAC key for outbound `X-Signature` |
| `SHOW_DEMO_BANNER` | optional | `1` shows the DEMO banner and demo logins |
| `SEED_DEMO` | optional | `1` seeds DEMO data during the Vercel build (only if the DB has no users) |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | optional | Any OpenAI-compatible endpoint; unset = built-in engines (clearly labelled) |
| `PUBLIC_URL` | optional | Base URL for share links (defaults to the request host) |

## Database

- **Now (interim):** a free **Prisma Postgres** created with `npx create-db` (Singapore, the nearest region offered), migrated and seeded. **It is deleted on 4 Dec 2026, 00:56 IST (the night of 3 Dec) unless claimed.** The claim link is `CLAIM_URL` in the git-ignored `.env.db` in this folder (free Prisma account, no card).
- **Target:** Supabase in Mumbai (owner step 1). Pooled URL for the app, direct URL for migrations, SSL enforced, RLS enabled on every table with no policies **and** all privileges revoked from Supabase's `anon`/`authenticated` roles after every migration, so the Supabase Data API exposes nothing.

## What the owner must do

1. **Before 3 Dec 2026 midnight**: either claim the interim database (open `CLAIM_URL` from `.env.db`, free) **or** create Supabase:
   Vercel dashboard → project **furniture-ms** → **Storage** → **Create Database** → **Supabase** → region **Mumbai (ap-south-1)** → plan **Free** → environments: Production → **Create / Connect**. Then run from this folder:
   ```bash
   bash scripts/switch-to-supabase.sh
   ```
   It removes the interim `DATABASE_URL`, turns on the DEMO seed, redeploys (the build migrates, locks the schema down and seeds) and checks `/api/health`.
2. **AI (optional)**: nothing is required. To add a model, set `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` (OpenAI-compatible) in Vercel.
3. **Before real customers**: in Settings set the legal name, UPI ID, bank details, invoice terms, quotation terms; in the database set each branch's real GSTIN, address and invoice prefix; confirm GST rates and HSN codes per category with your CA (defaults follow GST 2.0: 18% for furniture 9401/9403 and mattresses 9404, 5% for furniture wholly of bamboo/cane/rattan); review margin rules, markdown ladder, workshop stages and delivery slots; change all passwords and deactivate demo staff; then start from an empty database (`npm run db:migrate`, create the owner) and remove `SHOW_DEMO_BANNER`.
4. **E-way bills**: generate them on ewaybillgst.gov.in (the shop has no GSP API) and paste the number on the invoice; dispatch is blocked until then for invoices above ₹50,000.
5. **Website (project 5)**: create a key in Website API with the scopes the store needs, set the webhook URL, and use the OpenAPI document.
