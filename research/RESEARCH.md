# Research: how Indian furniture shops run (Phase 1, FINDING)

Goal: understand the day-to-day of a furniture business in a tier-2 Indian city (Kanpur) well enough to design a back office that a showroom owner, a workshop supervisor, carpenters, fitters and an accountant will actually use, and that a future public e-commerce site (roadmap project 5) can sit on top of.

How this was researched (30 Nov 2026): official GST rate notifications and state compilations, vendor documentation and help centres of the competitors, marketplace partner pages, financing-partner pages and makers' published payment terms. Where a statement comes from practice rather than a document, it is marked **(practice)**: those points come from how comparable shops in North India commonly operate and are design assumptions to confirm with the first real client, not facts from a source.

Sources are numbered `[n]` and listed at the end.

---

## 1. Business types

| Type | What they sell | How money and work flow | What the software must do |
|---|---|---|---|
| **Ready-made showroom** (dealer/retailer) | Branded or wholesale-bought sofas, beds, dining sets, mattresses, office chairs, decor | Buy from manufacturers/wholesalers (often Delhi, Jodhpur, Saharanpur, Kirti Nagar markets) → display → sell from showroom or godown stock → deliver and assemble | Catalogue with variants, showroom vs godown stock, display pieces, quotations, GST invoice, delivery/assembly scheduling, purchase orders, supplier dues |
| **Custom / made-to-order workshop** (carpentry) | Beds, wardrobes, modular kitchens, sofas built to size; wood type, polish and fabric chosen by the customer | Measurement visit → quotation → advance (commonly 30-50%) [11][12] → job card in the workshop → stages (cutting → frame → carving/joinery → sanding → polish → upholstery → QC) → balance → delivery and installation | Job cards with specifications and dimensions, BOM and material issue against it, labour by carpenter, stage tracking, delay visibility, costing vs quote |
| **Hybrid** (most common in tier-2 cities, **practice**) | A showroom of ready pieces plus "same design in your size/wood/fabric" from the owner's own or a partner workshop | Both flows; a single order can contain stock items and made-to-order lines | One order that mixes stock lines and job-card lines; stock reserved at order time; job cards created per custom line; delivery only when every line is ready |

Notes:
- The Indian furniture market is still mostly unorganised: local carpenters and small workshops competing on price [9][10]. Software has to be simple enough for a shop with no IT staff and must work on a phone for people on the floor and on the road.
- Organised players credit **housing completions** and the **wedding season** for demand [8][9], which matches the seasonality section below.
- BUSY's furniture page lists the needs a vendor expects from this segment: customer orders, furniture BOMs, timber and board stock (CFT and sheets), job costing, advances, GST billing and outstanding [4]. That is a useful external checklist and it matches the hybrid flow above.

## 2. Selling and delivery

### 2.1 Quotations and estimates
- Customers compare 2-4 shops before buying a sofa or bedroom set **(practice)**, so a printable/WhatsApp-able quotation with photos, specifications, validity date and payment terms is the primary sales document. Vyapar markets quotation-to-invoice conversion without re-entering items as a headline feature for furniture shops [1].
- Quotations are revised (customer asks for a different fabric or a discount) → keep **revisions** (Q-0042 rev 2) and only one active revision.
- Custom pieces are quoted from **material cost + labour + overhead + margin**; experienced owners do this in their heads, which is where a pricing assistant helps (see §7).
- Validity: commonly 7-15 days because timber and board prices move **(practice)**.

### 2.2 Advance and balance
- Made-to-order: a deposit is "very common (often 50%)" for bespoke furniture because of material costs [12]; published terms from Indian makers range from **30% to confirm** with the balance before dispatch [11] to **50% to start production** with the balance when packed [11b].
- Ready stock: full payment at purchase or a token advance with balance on delivery **(practice)**.
- Payment modes: cash, UPI (dominant), card, bank transfer (NEFT/RTGS/cheque for bigger tickets), **finance/EMI** (paid to the shop by the finance company later), and **exchange credit** for old furniture.
- Rule for the system: an order can carry multiple receipts; delivery can be blocked until the balance is paid (setting), or released "on credit" by a manager.

### 2.3 Delivery and installation
- Deliveries use the shop's own tempo/pickup or a hired vehicle with 1-2 helpers; assembly (beds, wardrobes, modular) needs a **fitter/carpenter** on site **(practice)**. Marketplaces split this the same way: Pepperfry's partner page describes a Pepperfry-fulfilled model where the platform handles quality checks, delivery **and assembly**, versus direct-ship by the seller through empanelled logistics [7].
- US furniture retail systems (STORIS) treat **delivery scheduling with capacity calendars at the point of sale** as a core feature, so staff promise realistic dates at the counter [5]. Indian SME tools mostly leave this to a register or WhatsApp.
- What has to be captured: date + time slot, vehicle, driver/helpers, fitter, address and floor/lift, items, amount to collect on delivery, **proof of delivery** (photo + customer signature + name of the person who received it), damage notes, and installation completion.
- The e-way bill (see §5.2) must be generated before goods move when the consignment value exceeds the threshold, so the delivery screen must show it.

### 2.4 Warranty and service complaints
- Typical warranties **(practice; brands publish similar terms)**: 1 year on workmanship for solid wood, 3-5 years on frames, 5-10 years on mattresses (manufacturer), none on fabric wear or misuse. Termite treatment and polish touch-up are common paid services.
- Complaints: wobbling joints, drawer channel failure, polish peeling, fabric tear, mattress sagging, hinge/handle failure, termite. The flow is: ticket → inspection visit → repair at site or pick up to workshop → close with photo, with a check whether the item is still in warranty.

## 3. Product and costing

### 3.1 Made-to-order job cards
A job card carries: customer + order reference, item type, **dimensions** (L × W × H in inches or mm, or the room plan), **wood/board** (sheesham, mango, teak, rubberwood, engineered wood, BWP/MR ply, MDF, particle board), **finish** (natural/PU/Melamine/duco/laminate with shade code), **fabric** (code, colour, metres), hardware (hinges, channels, handles, locks), foam density, promised date, priority, assigned carpenter(s), and the **stage** history with times. Photos/sketches are attached **(practice)**.

### 3.2 Raw materials and BOM
- Units differ by material: timber in **CFT** (cubic feet), boards in **sheets** (8×4 ft) or sq ft, laminate in sheets, fabric in **metres**, foam in sheets/blocks by density, hardware in pieces/pairs/sets, polish and adhesive in litres. BUSY explicitly calls out timber in CFT and boards in sheets [4].
- A BOM per product (or per variant) lists components with quantity per unit and an allowed **wastage %** (timber cutting wastage is commonly 10-25%, **practice**). Odoo lets one master BOM apply components to specific variants ("Apply on Variants") [6]; Zoho Inventory models this as composite items/assemblies built from components [3].
- Material issue: the store/godown issues material **against the job card**; the variance vs BOM shows over-use or pilferage. Tally and BUSY handle this through manufacturing journals / job costing and material consumption [4][13].

### 3.3 Workshop stages
Default stages (customisable): **Design approved → Cutting → Frame/carcass → Joinery & carving → Sanding → Polish/finish → Upholstery/fabric → QC → Ready for dispatch**. Each stage has an expected duration per product type; the supervisor moves cards and logs labour hours per carpenter. Odoo models this as work orders at work centres with capacity and cost per hour [6].

## 4. Stock
- **Showroom vs godown**: display pieces sit in the showroom; boxed or bulk stock sits in a godown/warehouse; the workshop holds raw materials and WIP. Vyapar markets "location-wise inventory" and inter-godown transfers for furniture [1].
- **Display pieces** are sold "as is" at a discount after months on the floor, so each unit can be flagged *display*, with an age, and excluded from normal sale unless chosen.
- Transfers between locations are frequent (godown → showroom for display, godown → customer for delivery). Each transfer needs an out/in record; receiving can be confirmed by the other side.
- Reservation: when an order is confirmed, stock is **reserved** so the same unit is not sold twice; the last unit is the classic race.
- Stock ageing and dead stock matter because furniture ties up cash and floor space; slow movers need markdowns before the next season.

## 5. Money and compliance

### 5.1 GST rates after GST 2.0 (effective 22 Sep 2025)
The 56th GST Council (3 Sep 2025) rationalised rates into 5% / 18% / 40%; CBIC Notification 9/2025-Central Tax (Rate) dated 17 Sep 2025 applies from **22 Sep 2025** [14][15][16]. The West Bengal Commercial Taxes consolidated chart (as amended to 31 Mar 2026) lists the chapter 94 and related entries as follows [16]:

| HSN | Description (as notified) | Rate from 22 Sep 2025 | Before |
|---|---|---|---|
| 9401 (other than 9401 10 00) | Seats (sofas, chairs, office chairs, recliners), whether or not convertible into beds, and parts | **18%** | 18% |
| 9403 | Other furniture (beds, wardrobes, tables, dining sets, cabinets, TV units, modular furniture) **other than** furniture wholly of bamboo, cane or rattan, and parts | **18%** | 18% |
| 9403 | Furniture **wholly** made of bamboo, cane or rattan | **5%** | 12% [15] |
| 9404 | Mattress supports; mattresses, quilts, cushions, pouffes, pillows (stuffed/sprung/foam), other than the items below | **18%** | 18% |
| 9404 | Coir products (except coir mattresses) | 5% | 12% |
| 9404 | Products wholly of quilted textile ≤ ₹2,500 per piece; cotton quilts ≤ ₹2,500 per piece | 5% | 12% |
| 9405 | Luminaires and lighting fittings (lamps, decor lights) | 18% | 18% |
| 4412 / 4410 / 4411 | Plywood, particle board, fibre board (MDF) | 18% | 18% |
| 4410 (specified) | Cement-bonded / jute particle board, bagasse/rice-husk boards etc. | 5% | 12% [14][15] |
| 4403 / 4407 | Wood in the rough / wood sawn | 18% | 18% |
| 4408 | Sheets for veneering (specified) | 5% (I) / 18% (II) per description | — |
| 8302 | Base-metal fittings for furniture (hinges, channels, castors) | 18% | 18% |
| 5208-5212, 5407-5408 | Woven cotton / man-made fabrics (upholstery fabric) | 5% | 5% |
| 4107 etc. | Leather further prepared after tanning | 5% | 12% [14] |

Consequences for the software:
- **Rate depends on the product, not the shop**: a sofa and a mattress are 18%, a cane chair 5%. Each product carries an HSN and a tax rate; the invoice shows HSN-wise taxable value (required on invoices by turnover band) and CGST+SGST (intra-state) or IGST (inter-state, by place of supply).
- Rates must be **settings, not code** (they changed in 2017, 2018 and 2025).
- The 40% slab is not relevant to furniture.
- E-invoicing (IRN) applies to B2B invoices only when aggregate turnover exceeds ₹5 crore (Notification 10/2023-CT) [17]; most local shops are below it. The system records buyer GSTIN for B2B and exports a register for the CA; IRN generation is out of scope until a client needs it.

### 5.2 E-way bills
- Rule 138 of the CGST Rules: an e-way bill is needed when goods of consignment value **over ₹50,000** move, including to an unregistered buyer [18]. Uttar Pradesh uses the standard ₹50,000 threshold for intra-state movement [18][19].
- Part A: GSTIN of supplier/recipient, place of delivery (PIN), document number/date, value, HSN, reason for transport; Part B: vehicle number. Validity is by distance (1 day per 200 km for normal cargo since 1 Jan 2021) [18]. From 1 Jan 2025 an e-way bill can only be generated for documents not older than 180 days [20].
- The portal (ewaybillgst.gov.in) needs GSP/API credentials for direct generation, which a small shop does not have. Design: the invoice/delivery screen **warns when the value exceeds the threshold**, holds the Part A/Part B fields, lets staff paste the e-way bill number and validity after generating it on the portal, and **blocks dispatch** of an over-threshold delivery without an EWB number (setting). A JSON export in the portal's bulk-upload format is a P1 improvement.

### 5.3 EMI / finance partners
- Consumer-durable finance is common for furniture: Bajaj Finserv's EMI Network advertises furniture (e.g. Godrej Interio) at partner stores, pre-approved limits up to ₹3 lakh and tenures of 1-60 months; down payment depends on product and store, and a **transaction fee can be payable by the retailer** on "no-cost EMI" [21][22]. Card EMI via POS terminals (Pine Labs etc.) and other NBFCs (Home Credit, HDB, TVS Credit) work the same way **(practice)**.
- For the software: the customer pays a **down payment** to the shop; the **finance company** pays the rest (net of subvention/processing fee) later → a receivable from the finance partner, not the customer. Record partner, loan/approval reference, tenure, subvention % and expected disbursal; reconcile on disbursal; report the subvention cost in margin.

### 5.4 Exchange of old furniture
- "Exchange offers" (old sofa/mattress against a new one) are a standard showroom promotion **(practice)**. The old piece is inspected, given an **exchange value**, picked up on the delivery trip, and then refurbished and resold, sold to a kabadi/scrap dealer, or donated.
- For the software: an exchange record (item, condition, photos, offered value, approved by), linked to the new order as a **credit** (reduces the amount payable; it is a separate purchase from an unregistered person for GST, so the invoice value of the new item is not reduced; the CA decides treatment), pickup scheduled with the delivery, and disposal tracked with the recovered amount.

### 5.5 Seasonality
- Demand peaks around the **wedding season** (Nov-Feb and Apr-May in North India; furniture is part of trousseau/dowry purchases) and **Diwali/Dhanteras** (Oct-Nov, when buying new household goods is auspicious), plus Akshaya Tritiya (Apr-May); the monsoon (Jul-Aug) is slow and bad for wood (moisture), and the Shraadh/Pitru Paksha fortnight (Sep) is traditionally avoided for new purchases **(practice)**. Organised players publicly attribute growth to the wedding season [8].
- Design: demand forecasting by category and month using the shop's own history with seasonal indices, editable festival calendar in Settings, and pre-season reorder/production suggestions.

## 6. Competitors

| Product | Positioning | Strengths relevant here | Gaps for a furniture shop |
|---|---|---|---|
| **Vyapar** [1] | Mobile/desktop billing + inventory for small shops, furniture landing pages | Quotation → invoice, GST invoices, godown-wise stock and transfers, partial payments, delivery date on bill, simple BOM in manufacturing mode | No job cards/stages, no delivery & installation scheduling, no warranty tickets, no exchange or EMI receivable flow |
| **Marg ERP 9+** [23] | General ERP for retail/distribution (pharma, FMCG strong) | Accounting, inventory, multi-location, GST | No furniture edition found; manufacturing/job cards not furniture-specific; desktop-centric; reviewers rate it ~3.2/5 on Capterra |
| **Zoho Inventory** [3] | Cloud inventory with India GST | Composite items/assemblies (BOM), multi-warehouse, sales orders, integrations | Assemblies are a one-step build, no workshop stages or labour; users report BOM limitations; delivery/installation not modelled |
| **Tally Prime** [13] | The accountant's ledger in most Indian SMEs | Manufacturing journals, job costing, godowns, GST returns | Accounting-first; sales staff, workshop and fitters do not use it; no CRM, delivery or service flows |
| **BUSY** [4] | Accounting + inventory with a furniture manufacturing page | Furniture BOMs, timber in CFT and boards in sheets, job work, multi-level BOM, advances, delivery scheduling (claimed) | Desktop accounting UI; no customer-facing quotation design, phone screens for fitters, proof of delivery, AI |
| **Odoo** (MRP + Sales + Inventory) [6] | Full ERP, open core | Variant BOMs, work orders at work centres, capacity planning, product configurator | Heavy to implement; partner cost; Indian localisation and furniture specifics need customising |
| **Pepperfry (seller tools)** [7][24] | Marketplace with seller dashboard and fulfilment models | Catalogue management, fulfilment/assembly by Pepperfry or self-ship via partners, Unicommerce/Shipsy integrations | It is a sales channel (commission reported 15-28% by a third-party guide [24], unverified), not a shop's back office |
| **Urban Ladder** (operations) | Online + stores brand (Reliance Retail) | Own delivery and assembly crews, product content, warranty programmes **(public site, practice)** | Not available as software |
| **STORIS / furniture ERPs** (US/global) [5] | Furniture-specific retail ERPs | Special-order templates, delivery capacity calendars at POS, ATP dates, e-commerce integration | Not Indian (no GST/UPI/e-way bill), enterprise pricing |

Furniture-specific Indian software exists mainly as configured versions of general accounting tools (BUSY furniture, Vyapar landing pages). None of the products above combines **quote → order → job card → delivery/installation → warranty** with phone screens for fitters and a clean API for a web store, which is the gap this project targets.

## 7. AI opportunities without a paid model

| Need | Deterministic/statistical approach |
|---|---|
| "What should I quote for this custom bed?" | BOM × current material cost (weighted average from purchases) × wastage + labour hours × rate + overhead % → cost; margin rules by category; compare with the shop's historical won/lost quotes by price band → suggested price + floor price |
| Dead stock | Age since receipt, days since last sale, sell-through vs category; markdown ladder (e.g. 90 days → 10%, 180 → 20%, display pieces extra) bounded by cost + minimum margin |
| Seasonal demand | Monthly seasonal indices per category from history (with a festival calendar), trend over last 90 days, forecast next 30/60/90 days, pre-season stocking and production plan |
| Lead scoring | Source, budget, product interest, recency, engagement (visits, quotes, calls), stage → logistic-style score, plus next-best follow-up and a WhatsApp click-to-chat draft from templates |
| Workshop delays | Per stage: actual vs expected durations (historical median/percentiles per product type), current queue per carpenter, material shortages → probability of missing the promised date with a reason |
| "Ask your shop data" | Intent matcher over aggregates (sales, margin by category, top products, outstanding balances, overdue job cards, deliveries this week, dead stock, leads by source) with the numbers shown |

An OpenAI-compatible model may be plugged in through `AI_BASE_URL/AI_API_KEY/AI_MODEL` (same as Restaurant MS) for phrasing only; every screen must say which engine answered.

## 8. Requirements distilled
1. Mixed orders: stock lines + made-to-order lines, with stock reservation and job cards per custom line.
2. Quotation revisions, validity, print/PDF and WhatsApp share; convert to order without retyping.
3. Advance/balance/finance/exchange receipts; outstanding and receivables per customer and per finance partner.
4. GST invoices: HSN per line, rate per product (5/18), CGST+SGST vs IGST by place of supply, buyer GSTIN, e-way bill fields and threshold enforcement, UPI QR for the balance.
5. Job cards with specs, BOM, material issue, labour, stages, delay prediction.
6. Stock by location (showroom, godown, workshop), display flags, transfers, reservations, ageing.
7. Purchases (raw materials and finished goods) with weighted-average cost, supplier dues.
8. Delivery & installation board: slots, vehicles, fitters, phone screen for crews, proof with photo + signature, COD collection.
9. Warranty and service tickets with in-warranty checks.
10. CRM: leads from walk-in/phone/website/Instagram, follow-ups, scoring, WhatsApp drafts.
11. Staff roles and sales commissions; reports with CSV; audit log; multi-branch; everything configurable.
12. A versioned, documented API for the future web store (products, stock availability, orders, customers) with signed keys.

## Sources
1. Vyapar, *Furniture Inventory Management Software*, https://vyaparapp.in/free/inventory-management-software/furniture ; *Furniture POS*, https://vyaparapp.in/pos-software/furniture ; *Furniture bill format*, https://vyaparapp.in/invoice-formats/furniture (accessed 30 Nov 2026).
2. Vyapar, *Manufacturing software*, https://vyaparapp.in/manufacturing (accessed 30 Nov 2026).
3. Zoho Inventory help, *Composite items* https://www.zoho.com/inventory/help/items/composite-items.html and *Assemblies* https://www.zoho.com/en-ng/inventory/help/items/assemblies.html ; community thread *Bill of materials* https://help.zoho.com/portal/en/community/topic/bill-of-materials.
4. BUSY, *Furniture business accounting software* https://busy.in/accounting-software/furniture/ and *Manufacturing* https://busy.in/accounting-software/manufacturing/ .
5. STORIS, *Software for casual furniture retailers* https://www.storis.com/?p=14817 and *Logistics & distribution* https://www.storis.com/logistics-distribution/ .
6. Odoo documentation, *Bill of materials* https://www.odoo.com/documentation/master/applications/inventory_and_mrp/manufacturing/basic_setup/bill_configuration.html and *Work centers* https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/manufacturing/advanced_configuration/using_work_centers.html .
7. Pepperfry, *Partner with us* https://www.pepperfry.com/partner-with-us.html ; Unicommerce KB, *Integration with Pepperfry* https://support.unicommerce.com/index.php/knowledge-base/integration-with-pepperfry/ .
8. Godrej Enterprises Group newsroom, *Furniture industry players see double-digit growth…* https://www.godrejenterprises.com/newsroom/news/furniture-industry-players-see-double-digit-growth-demand-momentum-continues-with-real-estate-boost .
9. IMARC, *India furniture market* https://imarcgroup.com/india-furniture-market ; Mordor Intelligence, *India furniture market* https://www.mordorintelligence.com/industry-reports/india-furniture-market .
10. Inc42, *Long game begins for furniture ecommerce* https://inc42.com/features/long-game-begins-for-furniture-ecommerce/ .
11. Furniture Roots, *FAQ* (30% advance to confirm, balance on photo approval before dispatch) https://furnitureroots.com/frequently-asked-questions/ ; 11b. Alankaram, *FAQs* / *Shipping & return policies* (50% deposit for production) https://www.alankaram.in/faqs/ .
12. Handkrafted help centre, *How are payments typically structured?* https://handkrafted.zendesk.com/hc/en-us/articles/206201226-How-are-payments-typically-structured .
13. Tally Solutions, *Job costing and material consumption analysis in TallyPrime* https://tallysolutions.com/tally/job-costing-material-consumption-analysis-tallyprime/ ; *Manufacturing inventory management* https://tallysolutions.com/inventory-management-software/manufactures/ .
14. PIB backgrounder on GST 2.0 rate changes by sector (Sep 2025) https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/sep/doc202595629301.pdf (wood products, leather, handicrafts).
15. Directorate of Commercial Taxes, West Bengal, *Major recommendations of the 56th GST Council meeting, Part B* (9 Sep 2025) https://comtax.wb.gov.in/GST/GST_PPU/Major%20recommendations_56th%20GSTCM%20Part%20B_20250909.pdf (furniture of bamboo/rattan/cane 12% → 5%; cement/jute particle board 12% → 5%).
16. Directorate of Commercial Taxes, West Bengal, *Consolidated GST rate chart of goods w.e.f. 22.09.2025, as amended up to 31.03.2026* (corresponding to CBIC Notification 9/2025-Central Tax (Rate), 17 Sep 2025) https://comtax.wb.gov.in/GST/GST_PPU/CONSOLIDATED%20GST%20RATE%20CHART%20OF%20GOODS_20260416.pdf (entries 490-494 of Schedule I; 153-163, 377, 610-615 of Schedule II).
17. ClearTax, *E-invoicing applicability* (₹5 crore AATO from 1 Aug 2023, Notification 10/2023-CT) https://cleartax.in/s/e-invoicing-gst .
18. ClearTax, *E-way bill rules and compliance* https://cleartax.in/s/eway-bill-gst-rules-compliance and *State-wise threshold limits* https://cleartax.in/s/state-wise-threshold-limits-e-way-bills .
19. BUSY, *State-wise threshold limits for e-way bills* https://busy.in/gst/state-wise-threshold-limits-for-e-way-bills .
20. Legaldev, *E-way bill rules and generation guide* (180-day document limit from 1 Jan 2025) https://legaldev.in/blog/e-way-bill-rules-generation-guide .
21. Bajaj Finserv, *Buy Godrej furniture on easy EMI* https://www.bajajfinserv.in/godrej-furniture ; *Furniture on the EMI Network* https://www.bajajfinserv.in/emi-network-home-needs-on-emi .
22. Onmanorama, *Get furniture on no-cost EMI with the Bajaj Finserv EMI Network card* (25 Jun 2024) https://www.onmanorama.com/news/business/2024/06/25/bajaj-finserv-emi-network-card-furniture-home.amp.html .
23. Capterra, *MARG ERP 9+* https://www.capterra.com/p/151832/Erp-Software-9/ .
24. SW Cybernetics, *Pepperfry seller guide 2026* (third-party, commission ranges unverified) https://swcybernetics.in/knowledge-base/pepperfry-seller-guide-2026 .
