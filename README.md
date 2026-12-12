# Mergo — LCL consolidation & FCL shipping

Multi-tenant web app for freight forwarders shipping from overseas origins (China, India, Dubai …) to Dar es Salaam.
Built with **Next.js 15 (App Router) + Supabase (Postgres, Auth, Storage) + Tailwind**.

> White-label: set `NEXT_PUBLIC_APP_NAME` to change the displayed name.

## The flow

```
LCL:  Receive goods (origin) → Load into container → Seal (stuffed) → Assign to BL → In transit
      → Arrived Dar → Under customs → Cleared → Offload tally at warehouse → Release → Delivered

FCL:  Book container for one customer → Stuff + packing lines → Seal → Assign to BL → In transit
      → Arrived → Under customs → Cleared → Delivered to customer → Empty returned
```

| Module | Where | What it does |
|---|---|---|
| Settings | `/settings` | Origin branches, cargo categories, **rates per category per branch**, heavy-cargo threshold, **TZS exchange rate**, staff accounts |
| LCL receiving | `/receiving` | Customer (looked up by phone), items with CBM / KG / pcs / packages, auto-priced; printable goods receipt |
| Containers | `/containers` | Create container (ISO 6346 check-digit validated, 20GP/40GP/40HQ/45HQ), load waiting LCL items with live CBM/KG capacity bars, FCL packing lines, status timeline, documents |
| Bills of lading | `/bls` | One master BL → many containers. Documentation assigns containers after stuffing. Combined packing list per BL |
| Documents | container & BL pages | Auto packing list + uploaded commercial invoice, BL, others (Supabase Storage, private) |
| Dar warehouse | `/warehouse` | Inbound containers, offload tally (counted vs shipped, short/damaged, location), release orders (blocked if unpaid), deliveries |
| Payments | `/payments` | Origin or destination, USD or TZS (converted at the FX rate, which is stored on each payment) |
| Customers | `/customers` | History, volumes, balances |
| Public tracking | `/track` | Customer enters receipt no + phone |

## Pricing rule (enforced in the database)

```
charge = max(chargeable_qty × rate, min_charge)        -- per item line
chargeable_qty = CBM | KG | PCS                        -- the category's default basis at that branch
heavy cargo: if basis is CBM and kg/CBM > threshold and a KG rate exists → charged by KG
```

- The threshold is set per company (default 500 kg/CBM) and can be overridden per category.
- Rates are versioned by `effective_from`. A new rate doesn't change receipts already recorded, and each item stores the rate it was charged at.
- Trigger `trg_price_item` is the source of truth. `src/lib/pricing.ts` only shows the live preview in the receiving form.

## Platform (multi-client) model

Mergo is one application serving many cargo companies. Each company's data is isolated by row-level security. **You (Serengeti Labs) are the super admin** above all companies.

| | Super admin (`/admin`) | Client company admin (`/settings`) |
|---|---|---|
| Create companies + first admin login | ✓ | |
| Approve self-registered companies | ✓ | |
| Suspend / reactivate a company | ✓ (instantly locks all its users out of all data) | |
| Plan, monthly fee, paid-until, private notes | ✓ | sees plan and paid-until only |
| Usage per company (users, receipts, containers, CBM, last activity) | ✓ | |
| Reset any user's password, block a user | ✓ | |
| Company name, contact details, TIN, heavy-cargo threshold | ✓ | ✓ |
| Branches, categories, rates, FX, staff | | ✓ |

**Company lifecycle:** `pending` (self-registered, waiting for you) → `active` → `suspended`. Only active companies can reach any data. Pending and suspended users see a status page with your support contact (`NEXT_PUBLIC_SUPPORT_CONTACT`).

**Subscriptions:** set the plan, monthly fee and paid-until date per company, and use "+1 / +3 / +12 months" to extend. Clients see a banner from 5 days before the due date. Suspending is a manual decision.

### Make yourself super admin (once)
After running the migrations, sign up or create your user, then in the Supabase SQL editor run:
```sql
insert into platform_admins (user_id)
select id from auth.users where email = 'your-email@example.com';
```
Sign in again and you'll land on **/admin**. If you also run your own cargo company in Mergo, create it in /admin and add yourself as a user. The sidebar then shows both the platform console and your company.

## Receipts

- **Goods receipt:** saving received goods opens the receipt straight away, and the print dialog appears automatically. The page has **Send on WhatsApp** (items, packages, CBM, charge, paid, balance and a tracking link), **Record payment** and **Receive more goods**. Reprint it any time from the receipt page.
- **Payment receipt:** recording a payment opens an official receipt (`PMT-…`). It shows the amount in USD or TZS with the exchange rate and USD equivalent, method and reference, total charge, paid to date and balance after this payment, "PAID IN FULL" when settled, the cashier's name, and the branch where it was paid. It also has a WhatsApp button and, when fully paid, a shortcut to **Issue release note**. Reprint it from the payment number on the receipt or Payments page.
- **Bilingual:** each branch can set a **Receipt 2nd language** (Chinese, Hindi, Arabic, Turkish, French or Swahili), printed under or beside the English labels. Goods receipts use the receiving branch's language. Payment receipts use the origin branch's language (paid at origin) or the pickup warehouse's language (paid in Tanzania). Have local staff review the wording once (`src/lib/receipt-i18n.tsx`).

## Branches, addresses & contacts

Settings → **Branches & warehouses**. Each branch has a code, name, **type**, country, city, address, contact person, two phones, WhatsApp, email and opening hours.

- **Origin** branches (Guangzhou, Yiwu, Dubai, Mumbai…) receive goods and stuff containers. Only these appear in receiving, containers, rates and special rates (also enforced in the database).
- **Destination / pickup** warehouses (e.g. Dar es Salaam) are where customers collect.
- The **goods receipt** prints "Received at" (the origin branch) and "Collect in Tanzania at" (the pickup warehouse).
- The **release note** prints "Collect your goods at" (pickup warehouse, highlighted) and "Shipped from". If there are several pickup warehouses, staff choose one when issuing the note.

## Release notes (customer pickup)

When a shipment is **fully paid**, at origin or in Dar and at any stage, staff issue a **release note** from the receipt page.

- **Number and code:** `RN-26000001` plus a 6-character verification code. It can name an authorised collector (name, ID number, phone).
- **Delivery:** print it (A5, "PAID IN FULL") or **send it on WhatsApp** to the customer's number in one click.
- **Rules (in the database):** a note can't be issued while there's a balance (admins can override, and the balance is recorded). Only one valid note per shipment. Cancelling needs a reason and allows a new note.
- **When the cargo is offloaded:** the warehouse searches by note number, enters the **verification code**, and releases. The note becomes *used* and appears on the release order.
- **Tracking:** customers see "Paid in full · Release note RN-…" and are told when the goods are ready to collect.
- A payment that clears the balance prompts staff to issue the note.

## Shipments tracker

**Shipments** (`/shipments`) lists every shipment in one table: each LCL receipt and each FCL container.

- **Columns:** shipment no., type, received date, customer name and phone, origin, goods, packages, CBM and KG, container(s), size and seal, BL and booking, shipping line, vessel and voyage, ETD (and sailed), ETA (and arrived), status, PAD, charge (and special discount), paid, balance, payment status, release order and delivery.
- **Filters:** search (shipment, customer, phone, container, BL, booking, vessel, goods), LCL or FCL, status (or *open*), payment (paid, partly paid, unpaid, *owing*), origin, received dates, ETA dates. Sort by newest, oldest, ETA, balance or customer.
- **Totals** for the filtered set: count, CBM, charged, paid, outstanding.
- **Export to Excel (CSV)** downloads the filtered list with every column.
- Built on the database view `v_shipments` (migration 0007).

## Export workflow (master BL)

Open **Export shipments** and create a shipment (master BL; use the booking number until the line issues the BL). The BL page walks through:

| Step | What happens |
|---|---|
| **Booking** | Shipping line, booking no./date, vessel/voyage, POL/POD, ETD/ETA, SI and CY/VGM cut-offs, containers booked, freight terms, release type. *Confirm booking* needs a booking no. and line |
| **Containers** | Add any number of stuffed containers (LCL and FCL) to one master BL. Per container: gate-in, loaded-on-vessel, VGM |
| **Gated in** | All containers must be sealed (stuffed + seal no.). Stamps gate-in on each |
| **On board** | Shipped-on-board date; stamps loaded-on-vessel. Containers can no longer be added or removed |
| **Sailed** | ATD; every container moves to *In transit* together |
| **Export charges** | Ocean freight, THC, BL fee, seal, VGM, trucking, telex fee… per BL or per container, any currency with FX to USD, vendor, invoice no., paid/unpaid. Shows **margin** = revenue − costs |
| **BL release** | Telex release (date), original BL (courier, tracking, dispatched, received in Dar) or seaway bill. Uploading a BL draft, BL copy or telex release fills the dates |
| **Documents** | Checklist: booking confirmation, BL draft, BL copy, telex/OBL, signed packing list, CoO, export declaration, VGM, charge invoices, plus **a commercial invoice per consignee** (each LCL receipt and FCL container). The combined packing list is generated |
| **Send to Dar** | Allowed when containers are on board, the BL copy is attached and every consignee has an invoice (admins can override) |
| **Pre-arrival (Dar)** | The Dar team sees shipments on the water by ETA with document status, records the PAD/TANCIS reference and marks arrival (containers → *Arrived*) |

## Phone numbers & country codes

Customers can be from Tanzania or neighbouring countries (Kenya, Uganda, Rwanda, Burundi, DRC, Zambia, Malawi, Mozambique …) as well as origin countries (China, India, UAE, Turkey …).

- Receiving and FCL booking have a **country code picker** next to the phone number. It defaults to the company's **Default phone country** (Settings).
- Staff can type `0712 345 678` (uses the picked code), `+254 712 345 678` or `00254…` (the typed code wins).
- Numbers are stored as full international digits (`254712345678`) and shown as `+254 712 345 678` everywhere, including printed documents.
- Search finds customers with or without the leading 0. Public tracking accepts the local or the international form.

## Customer special rates (discounts)

A customer can have negotiated rates, e.g. standard General goods = $500/CBM but customer X pays $400/CBM.

- Set them on the **customer page → Special rates**. Only admin or finance roles can do this. Choose the category and branch (or all branches), and the CBM, KG or PC rates and minimum charge. Fields you leave empty keep the standard rate. Add an optional validity period and a note on who approved it.
- Receiving applies the special rate automatically, and the form shows the standard price crossed out.
- Every item stores the standard rate and charge next to the charged ones, plus `discount_usd`. Receipts and the customer page show the discount given, and the printed receipt shows it as "Special rate discount".
- To apply a new special rate to goods already received, set its "Valid from" on or before the receipt date and press **Re-apply rates** on the receipt (admin or finance; only before release).

## Setup

1. **Create a Supabase project.** In the SQL editor, run the files in `supabase/migrations/` in order (`0001` → `0010`).
   (Or use the CLI: `supabase link` then `supabase db push`.)
2. In **Authentication → Providers**, keep Email enabled. While testing, you can turn off "Confirm email".
3. Copy `.env.example` to `.env.local` and fill in the URL, anon key and service-role key. The service-role key is only used by admins to create staff accounts.
4. Run `npm install` and then `npm run dev`. Open http://localhost:3000.
5. Make yourself super admin (see above), then create client companies in /admin. Client admins sign in and set up their branches, categories, rates and exchange rate under Settings.

**Deploy:** push to GitHub, import the repo in Vercel, and add the same env vars.

## Roles

`admin` (settings + everything), `origin`, `documentation`, `warehouse`, `finance`. For now, every role can use all operational screens, and only admins can change settings or create staff. RLS isolates each company's data.

## Built-in safeguards

- An item can't be loaded into a sealed container, an FCL container, or a container at another branch.
- Items can't be removed once a container is sealed.
- A container can't be sealed without a seal number and goods.
- A container can't depart without a BL.
- A container can't be marked offloaded until every line is tallied.
- Goods can't be released with an unpaid balance (admins can override; the override is noted on the release order).
- A container number can only be active once at a time (numbers are reused across trips).
- TZS payments are blocked until an exchange rate is set.

## Planned next (schema is ready for them)

- **Price master per product/item per branch:** add a `price_master` table (item → branch → rate). The pricing trigger looks it up before the category rate.
- **One-off discounts and waivers** (on top of special rates): add an `adjustments` table (receipt_id or container_id, type, amount_usd, reason, approved_by). The balance views subtract it.
- Integration with the LCL delivery dispatch system: release orders with `delivery_method = 'delivery'` are its input.
- SMS/WhatsApp notifications on stage changes, and customer invoices/statements.

## Project layout

```
supabase/migrations/   schema, triggers, views, RLS, storage policies
src/lib/               supabase clients, auth, pricing preview, ISO 6346 check, formatting
src/app/(app)/         staff screens (receiving, containers, bls, warehouse, payments, customers, settings)
src/app/print/         printable receipt, packing lists (container / BL), release order
src/app/track/         public cargo tracking
```
