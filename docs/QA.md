# QA log

Phases 4-7 (testing, bug hunt, comparison, re-test). Newest results at the top of each section.

## Test suites

| Suite | Where | What it covers |
|---|---|---|
| `tests/unit/pure.test.ts` | Vitest | GST maths (inclusive/exclusive, CGST/SGST odd paisa, IGST, line and document discounts, composition, round-off, HSN summary), e-way threshold and validity by distance, GSTIN format, demo catalogue follows GST 2.0 rates; invoice numbers ≤ 16 chars per FY, quote revisions; warranty date maths; BOM per variant, explosion with wastage and size factor, cost/price/floor/mark-up, charm pricing, win-rate bands; all six AI engines (price suggestion never below floor, markdown ladder capped at floor, seasonal index, lead score, delay prediction, ask-data intents incl. Hinglish); permission matrix; share links, API keys, webhook signatures; CSV formula guard; phones, WhatsApp links, amount in words; default settings validate |
| `tests/unit/domain.test.ts` | Vitest + PGlite (demo base data) | Quotation create → revise (R2, old superseded) → convert; sales discount/floor limits vs owner; expired quotes; orders with stock + custom lines (reservation, job card with exploded BOM, out-of-stock refusal); display pieces sold "as is" and restored on cancel; workshop stage rules, material issue limited by stock, returns, labour at the carpenter's rate, actual cost, completion makes the order ready; production for stock; transfers and protected adjustments; purchases with partial receipt, weighted cost, supplier dues; payments (advance/balance, no overpay, idempotent, refunds), EMI disbursal and subvention, exchange credit once; invoices (CGST+SGST, IGST out of state, one per order, e-way fields, cancel + re-issue); invoiced orders cannot be cancelled first; delivery rules (slot, quantities, invoice, e-way, custom pieces done) and proof of delivery (photo + signature, stock leaves, balance collected, idempotent), failed trips, pickup/service-visit contact; warranty tickets; leads; website API orders (reserve, idempotent by external_ref, out of stock); AI on live data; settings validation |
| `tests/unit/postgres.test.ts` | Vitest + **real Postgres 16** (`TEST_DATABASE_URL`; Docker locally, service container in CI) | RLS on every table; **true-parallel races**: 40 invoice numbers unique, gap-free and ≤ 16 chars; 30 parallel quotations consecutive; 12 buyers for the last unit → exactly 1 order and no orphans; 8 cashiers taking the full balance at once → 1 payment; the same payment ×8 → 1; two job cards drawing the last 3 sheets → 1, never negative; 10 job cards drawing from 6 → exactly 6; 10 parallel invoice requests → 1 invoice; website retrying one order ×6 → 1 order |
| `tests/e2e/roles.spec.ts` | Playwright | Health = real Postgres; signed-out redirect; wrong password; login for every role (incl. mobile number) to the right home; forbidden-page sweep for sales, workshop, carpenter, driver, inventory, accounts; crews cannot download reports; sales sees only their quotations; API without/with a bad key 401; OpenAPI public; tampered share link 404; files need a session |
| `tests/e2e/sales.spec.ts` | Playwright | Quotation with a stock lamp + a custom 84×78 bed: AI price hint ("no AI model needed"), save, print, WhatsApp link, convert → order with a PNK job card; stock order: UPI QR, advance with UTR, tax invoice with HSN summary, schedule a trip, dispatch; discount above 10% refused for sales; lead → call logged → score → quotation with the customer filled in |
| `tests/e2e/ops.spec.ts` | Playwright | Workshop: open a job card, issue material, log hours, move stage, delay prediction; PO for plywood → receive into the workshop store; godown → showroom transfer as a display piece → receive; warranty ticket → resolve; exchange proposal → owner approval; reports + sales-register CSV, AI engine notes, ask-your-data, settings save, audit; website API end to end (create key, products, stock, order, idempotent replay, mismatch 409, missing key 400, out_of_stock 409, order lookup); price tags with QR, customer statement, e-way bill JSON |
| `tests/e2e/smoke.spec.ts` | Playwright | Every owner page (44) and the first detail page of each module render without errors |
| `tests/e2e/phone.spec.ts` | Playwright, **Pixel 7** | Sales on a phone: quick lead, order with a new customer, invoice, trip for the driver (no horizontal scroll); driver's phone: start trip, POD refuses without a photo, photo (compressed in the browser) + finger signature → delivered; carpenter logs hours on an assigned job card |

## Bugs found and fixed

| # | Found by | Bug | Fix |
|---|---|---|---|
| 1 | Real-Postgres race test | **Two counters adding customers at the same moment failed** ("Could not save the customer"): customer codes came from `count(*) + 1`, so parallel inserts collided | Atomic `customer` counter (`INSERT … ON CONFLICT DO UPDATE … RETURNING`), seeded to the number of demo customers; on a code clash the counter jumps past the highest existing code (self-healing for imported data) |
| 2 | E2E (website API) | **Every error inside an idempotent API write came back as HTTP 500** (out of stock, idempotency mismatch, validation): the route did `return idempotent(...)` inside `try` without `await`, so rejections escaped the handler | `return await idempotent(...)` in all write routes; E2E asserts 409/400 codes |
| 3 | E2E (phone, driver) | **Trips scheduled from an order had no contact name or phone**: the driver's list showed a blank customer and the Call button was missing | Trips default to the order's customer (name, mobile); regression test |
| 4 | Bug hunt | Pickups of exchanged furniture and service visits had **no customer name, phone or address** for the crew | Derived from the exchange's/ticket's customer; regression test |
| 5 | E2E (desktop) | After recording an advance, the trip form still proposed collecting the **old full balance** and then refused it as "more than the balance due" (uncontrolled inputs keep their first default) | Payment and trip forms are keyed by the current balance so they reset with fresh defaults |
| 6 | Bug hunt | **An order with an issued GST invoice could be cancelled**, leaving a live tax invoice for a cancelled sale | Cancelling is refused until accounts/owner cancel the invoice; regression test |
| 7 | E2E (Pixel 7) | **Sales dashboard scrolled sideways on phones**: grid items kept the 560 px minimum width of tables inside them | `min-w-0` on every section card (tables scroll inside their card) |
| 8 | E2E | `/api/files/…` redirected API clients to the login page instead of answering 401 | Excluded from the cookie gate; the route does its own session check |
| 9 | E2E (accessibility) | The lead list filter and the "Add a lead" form both had a control labelled "Source" | Filter labelled "Filter by source" |
| 10 | Unit test | Dead-stock advisor gave no explanation for items **already priced below the floor** (it silently suggested 0%) | Explicit advice: do not discount, bundle it or move it to the showroom floor |
| 11 | Seed review | Open leads from 3 months ago showed as overdue follow-ups; "sales this month" was ₹0 on the 1st of a month | Leads silent for 3+ weeks are closed as lost (as a sales team would); dashboard KPIs use the last 30 days |
| 12 | Security review | Three exported server actions were not used by any screen but were still callable endpoints | Removed |
| 13 | Lint (React purity) | `Date.now()` during render on the dashboard and leads list | `nowMs()` helper |
| 14 | Seed | Job cards were inserted before their order lines (foreign-key failure on a fresh database) | Insert order fixed |

## Bug-hunt checklist

| Area | How it was attacked | Result |
|---|---|---|
| Wrong roles / branches | Forbidden-page sweep per role (E2E); every server action and route re-checks the permission; branch-pinned staff cannot open another branch's quotations, orders or invoices; crew screens only show trips/job cards assigned to the user; carpenters can only move their own job cards | Pass |
| Concurrency | Real Postgres: numbering, last unit, double payment, same payment ×8, last material, parallel invoices, API retries | Exactly-once |
| Money & GST | Paise everywhere; inclusive extraction; odd paisa to SGST; IGST by place of supply; discount allocation; round-off; composition; refunds ≤ paid; EMI credited once; exchange credit once | Pass |
| Stock | Reserved and display units cannot be adjusted or transferred away; display pieces only sold when chosen; cancel restores reservations and display flags; delivery consumes the reservation once | Pass |
| Dispatch rules | No invoice → blocked; > ₹50,000 without e-way bill → blocked; custom piece not finished → blocked; POD without photo/signature/name → refused | Pass |
| Website API | No/invalid/revoked key 401, missing scope 403, 120/min rate limit, Idempotency-Key required, mismatch 409, in-progress 409, body > 64 KB 413, unknown SKU 422, out of stock 409 with details, duplicate external_ref returns the same order | Pass |
| Uploads | Only JPEG/PNG/WebP by magic bytes (SVG refused), ≤ 400 KB after browser compression, staff-only file route, product photos public by id | Pass |
| Invalid input | Quantities, negative/over-precise rupees, discounts above the line value, past dates, bad GSTIN/PIN/mobile/vehicle/e-way numbers, wrong time slots, over-delivery, over-receipt, CSV formula injection | Rejected with messages |

## Test runs (latest)

| Run | Result |
|---|---|
| Unit (Vitest: pure + PGlite domain + **real Postgres 16 races** in Docker) | **66 / 66** |
| E2E, local production build (desktop + Pixel 7) | **34 / 34** |
| CI on every push (lint, typecheck, unit incl. races, migrate+seed twice, build, E2E on real Postgres) | **green** on every commit since the build was complete (66/66 unit, 34/34 E2E) |
| **E2E against production** from GitHub's network (workflow "E2E against production", run 46501390256, 1 Dec 2026) | **34 / 34 passed, no retries needed** (6.2 min) |
| Previous production run from GitHub (run 46499984081) | 33 / 34: the lead test searched before its "save" action finished on the slower link (test race, not an app bug: the phone test that waits for the confirmation passed); the test now waits for "Lead added." |
| E2E against production from Shubh's laptop (1 retry allowed) | 30 passed + 2 flaky (one `ERR_CONNECTION_RESET` on this laptop's connection) + 1 failed (the phone test clicked "Create order" before the new customer was saved on the slow link; test fixed to wait) |

## Performance (production, interim database)

`node scripts/perf-nav.mjs https://furniture-ms-one.vercel.app` (full page loads from Kanpur as the owner, 2 rounds): dashboard 0.5-0.6 s, quotations 0.4-0.6 s, catalogue 0.5 s, deliveries 0.3-0.4 s, workshop ~1.0 s, orders 0.9-1.2 s, AI pages 0.7-0.9 s, reports 0.8-1.6 s, stock 1.0-2.0 s (ageing walks every receipt). Every request pays a TLS connect and ~60 ms per query to the interim Prisma Postgres in Singapore; on Supabase in Mumbai (same region as the functions) these should drop sharply after `scripts/switch-to-supabase.sh`. Re-measure then.

## Known limitations / open issues

- Interim database is a temporary Prisma Postgres in Singapore: **claim it before 4 Dec 2026 00:56 IST** or attach Supabase (one command).
- No sales returns / GST credit notes after delivery (orders can be cancelled and refunded before delivery).
- No full accounting or GSTR filing; CSV registers are provided for the CA's Tally.
- E-way bills are generated on the government portal (JSON export provided); no GSP API integration.
- No offline mode; the crew app needs mobile data (photos are compressed to ≤ 350 KB).
- WhatsApp is click-to-chat (free); automatic sending needs the paid WhatsApp Business API.
- Rate limits are per serverless instance (in-memory).
- Photos are stored in Postgres (bytea): fine for a shop's volume on the free 500 MB Supabase tier, but move to object storage if photo volume grows.
- Demo product images are drawings; real photos are uploaded per product.
