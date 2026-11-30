# Comparison with leading products (Phase 6)

Compared against **Vyapar**, **Marg ERP 9+**, **Zoho Inventory**, **TallyPrime**, **BUSY**, **Odoo** (Sales + Inventory + Manufacturing), **Pepperfry's seller tools** and **Urban Ladder's operations**, plus a furniture-specific retail ERP (**STORIS**), using their public product pages, help centres and review listings collected in [research/RESEARCH.md](../research/RESEARCH.md). Competitor details are as publicly described; nothing was tested inside their products. "Furniture MS" = this project. Urban Ladder is not sold as software, so its column describes how its own operation works publicly.

Legend: ✅ has it · ◐ partial / add-on / configuration · ❌ no · ? not public · — not applicable

## Feature by feature

| Area | Furniture MS | Vyapar | Marg | Zoho Inv. | Tally | BUSY | Odoo | Pepperfry seller | STORIS |
|---|---|---|---|---|---|---|---|---|---|
| GST invoice with HSN summary, CGST/SGST vs IGST by place of supply | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ◐ (Indian localisation) | — (platform invoices) | ❌ (US tax) |
| GST 2.0 rates as data (18% furniture, 5% bamboo/cane, quilts ≤ ₹2,500) | ✅ per category/product, editable | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | ❌ |
| E-way bill: threshold check, fields, block dispatch without it | ✅ + portal bulk-upload JSON | ✅ (e-way module) | ✅ | ✅ | ✅ | ✅ | ◐ | — (platform) | ❌ |
| Quotation → order without retyping, revisions | ✅ revisions R2, R3… | ✅ | ✅ | ✅ (estimates) | ◐ | ✅ | ✅ | ❌ | ✅ |
| Made-to-order line with dimensions, wood, finish, fabric | ✅ | ❌ | ❌ | ❌ | ❌ | ◐ (custom fields) | ◐ (configurator) | ❌ | ✅ (special orders) |
| BOM per product/variant with wastage | ✅ variant-specific lines | ◐ (simple) | ◐ | ✅ (assemblies) | ✅ | ✅ multi-level | ✅ | ❌ | ◐ |
| Workshop stages, job cards, material issue vs BOM, labour per carpenter | ✅ | ❌ | ◐ | ❌ (one-step assembly) | ◐ (manufacturing journal) | ◐ (job work, WIP) | ✅ (work orders) | ❌ | ❌ |
| Custom-size costing → suggested quote with floor price | ✅ (BOM × size factor) | ❌ | ❌ | ❌ | ❌ | ◐ (job costing after the fact) | ◐ (BoM cost) | ❌ | ❌ |
| Showroom vs godown stock, display pieces, transfers | ✅ display flag + sell "as is" | ✅ godowns | ✅ | ✅ warehouses | ✅ godowns | ✅ | ✅ | — | ✅ |
| Reservation at order time (last unit sold once) | ✅ race-tested | ◐ | ? | ✅ (committed stock) | ❌ | ◐ | ✅ | ✅ (platform) | ✅ |
| Advance / balance / refunds, UPI QR with exact amount | ✅ | ✅ | ✅ | ◐ (payment links) | ◐ | ✅ | ◐ | — | ◐ |
| EMI / finance-partner receivable with subvention | ✅ | ❌ | ❌ | ❌ | ◐ (ledger) | ◐ (ledger) | ❌ | ✅ (platform EMI) | ✅ (finance) |
| Old-furniture exchange (value → credit → pickup → disposal) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ? | ◐ (trade-ins) |
| Delivery & installation scheduling (slot, vehicle, fitter) | ✅ | ◐ (delivery date on bill) | ❌ | ◐ (shipments) | ❌ | ◐ (claimed) | ◐ (delivery orders) | ✅ (platform logistics) | ✅ capacity calendars |
| Crew phone app with photo + signature proof of delivery | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ◐ (field service, paid) | ◐ (courier POD) | ✅ (mobile delivery) |
| Warranty check + service tickets | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ◐ (helpdesk app) | ◐ (returns) | ✅ |
| Leads from walk-in/phone/website/Instagram with follow-ups | ✅ + lead score | ◐ (party list) | ❌ | ◐ (Zoho CRM separately) | ❌ | ◐ | ✅ (CRM app) | ❌ | ✅ |
| WhatsApp share of quotation/invoice, reminders | ✅ free click-to-chat, signed links | ✅ | ✅ | ◐ | ◐ | ✅ | ◐ | — | ❌ |
| Staff commissions | ✅ delivered or paid basis | ❌ | ◐ | ❌ | ◐ | ◐ | ◐ | — | ✅ |
| Reports: margin by category with actual job costs, stock ageing, dead stock, workshop and delivery on-time | ✅ + CSV | ◐ | ◐ | ◐ | ◐ | ◐ | ✅ | ◐ | ✅ |
| AI: price suggestion, dead-stock markdown, seasonal demand, lead score, delay prediction, ask-your-data | ✅ no paid model, engine named | ❌ | ❌ | ◐ (Zia, paid tiers) | ❌ | ❌ | ◐ (paid AI) | ? | ◐ |
| Versioned API for an online store (keys, scopes, idempotency, OpenAPI) | ✅ | ❌ | ◐ | ✅ | ◐ (XML/ODBC) | ◐ | ✅ | ◐ (seller APIs) | ✅ |
| Price tags with QR / barcodes | ✅ SKU QR tags | ✅ barcodes | ✅ | ✅ | ◐ | ✅ | ✅ | — | ✅ |
| Customer statement of account | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | ✅ |
| Audit log; roles; multi-branch | ✅ | ◐ | ✅ | ✅ | ✅ | ✅ | ✅ | — | ✅ |
| Tally export / full accounting ledgers | ◐ CSV registers for the CA | ✅ | ✅ (full accounts) | ◐ (Zoho Books) | ✅ | ✅ | ✅ | — | ✅ |
| Works offline | ❌ | ✅ (desktop/app) | ✅ (desktop) | ❌ | ✅ | ✅ | ❌ | ❌ | ◐ |
| Sales returns / credit notes | ❌ (cancel before delivery; refunds) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Price | Free tiers (Vercel + Supabase) | free + ~₹3-10k/yr plans | licence | from free, paid tiers | licence/rental | licence | per user/month | commission 15-28% (third-party estimate) | enterprise quote |

## UX comparison

| Aspect | Seen elsewhere (public material) | Furniture MS |
|---|---|---|
| Who uses it | Accounting-first tools are used by the owner or accountant; workshop and crews stay on paper and WhatsApp | Separate screens per role: sales composer, workshop board, phone "My work" for carpenters and drivers, accounts payments/EMI |
| Custom furniture | Generic billing tools treat a custom bed like any item; size and finish live in a note | Dimensions, wood, finish, fabric and workshop notes are structured, drive the BOM and the job card, print on the quotation |
| Promising dates | Indian tools record a delivery date; STORIS-class tools compute it | Promised date per order, delay predictor per job card, dispatch blocked until pieces are ready |
| Disputes at the door | Proof is a signed paper challan, often lost | Photo + finger signature + receiver's name stored with the trip; cash/UPI collected becomes a receipt immediately |
| Compliance | E-way bill generation via GSP integrations in paid tiers | Threshold enforced, Part A data ready as portal JSON, number stored on the invoice and challan |
| AI | Paid add-ons or marketing claims | Six engines that run on the shop's own data, each screen says which engine answered |

## Gaps found and what was done

| Gap | Importance | Action |
|---|---|---|
| E-way bill data entry is slow (every Part A field retyped on the portal) | High for invoices > ₹50,000 | **Closed**: one-click JSON in the portal's bulk-upload layout from the invoice; dispatch still blocked until the number is saved |
| Showroom price tags / barcodes (Vyapar, BUSY, Zoho) | Medium: every display piece needs a tag | **Closed**: printable A4 price tags per product with a QR of the SKU, price, MRP, GST and warranty |
| Customer statement of account (all accounting tools) | Medium: needed for credit customers and B2B | **Closed**: printable statement with running balance from the customer page |
| Trips without a contact or address (found while testing pickups and service visits) | High for crews | **Closed**: trips default to the customer's name, phone and address for orders, exchanges and service tickets |
| Sales returns and credit notes | Medium-high once real sales start | **Open**: orders can be cancelled (and refunded) before delivery; post-delivery returns need a GST credit note flow |
| Full accounting (ledgers, GSTR filing, Tally sync) | High for the CA | **Open (by design)**: sales register, GST-by-HSN and receipts CSVs are provided for the CA's Tally; a Tally XML export is a follow-up |
| Offline mode | Medium (showroom internet usually works; crews have mobile data) | **Open**: needs a local-first rewrite; the crew app works on slow 4G with compressed photos |
| Automatic WhatsApp / SMS (no click) | Medium | **Open (cost)**: needs the paid WhatsApp Business API; click-to-chat links with templates are free |
| Payment gateway / card terminal integration | Medium | **Open (cost)**: exact-amount UPI QR covers most payments; the API accepts gateway captures from the future website |
| Multi-level BOM (sub-assemblies) (BUSY, Odoo) | Low for a single workshop | **Open**: single-level BOM with variant-specific lines and wastage |
| Delivery capacity calendar at quote time (STORIS) | Low-medium | **Open**: per-vehicle stop limit and slot clash checks exist at scheduling; no ATP date at quote time |
