# Furniture Works – white-label shop & workshop manager

One app for a furniture business that manufactures in-house: enquiries → square-foot quotes → production stages → piece-rate worker pay → material stock → invoices → profit & loss, plus web **counter billing**, a **Tally-style accounting system** (ledgers, vouchers, Day Book, Trial Balance, P&L, Balance Sheet, outstandings, GST) and an optional online store.

**Everything posts to the books automatically.** A sale or purchase bill, an order advance, a dispatch invoice, a supplier payment, an expense, a salary, a completed production stage or a worker payment each creates (or updates) its own voucher, so the accounts are always current without double entry.

Every client-specific value lives in **`brands/<id>/brand.config.json`** and **`public/brands/<id>/logo.svg`**. A new client = new brand folder + new Vercel project. No code changes.

- **Stack:** Next.js 15, TypeScript, Tailwind, Drizzle ORM, Postgres (Neon free tier on Vercel), embedded PGlite for local development.
- **Running cost:** Vercel Hobby/Pro + Neon free tier. No paid services needed; online payments, WhatsApp and SMS are off by default.

---

## 1. Run it locally (Node 20+)

```bash
npm install
cp .env.example .env.local          # then put a random AUTH_SECRET in it
npm run db:migrate                  # creates tables + seeds rates and the admin user
npm run seed:sample                 # optional demo data (remove later with seed:clear-sample)
npm run dev                         # http://localhost:3000  (staff login at /login)
```

Without `DATABASE_URL`, the app uses an embedded Postgres (PGlite) in `./.data`. Stop the dev server with **Ctrl+C**. If the local database ever fails to start after a forced kill, run `npm run db:reset-local` (local only, wipes local data).

| Command | What it does |
|---|---|
| `npm test` | unit tests: every pricing, pay, stock, P&L, GST, billing, double-entry and permission rule |
| `npm run build` | migrates the database, then builds (this is what Vercel runs) |
| `npm run seed:sample` / `seed:clear-sample` | add / remove `[SAMPLE]` demo data (also resets order, quote and invoice numbering) |
| `npm run backup` | JSON backup of every table to `./backups` (admins can also download it in Reports) |
| `npm run brand:new -- <id>` | creates a new client brand folder from the default one |
| `npm run import:tally -- <file.xlsx>` | imports Tally masters (groups + ledgers) from Excel; safe to re-run (admins can also upload it in **Accounts → Tally import**) |

## 2. Deploy to Vercel (first client)

1. Push this folder to a GitHub repository.
2. On Vercel: **Add New → Project →** import the repo. Framework is detected as Next.js; keep the default build command (`npm run build`).
3. **Storage → Create → Neon (Postgres)**, connect it to the project. This sets `DATABASE_URL`. Pick the region nearest to the client (e.g. Singapore/Mumbai for India) and set the same region for Vercel Functions (Project → Settings → Functions).
4. **Settings → Environment Variables:**
   - `BRAND_ID` = the folder name under `brands/` (e.g. `default`)
   - `AUTH_SECRET` = 32+ random characters (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD` = the owner's first login (they must change it on first sign-in)
5. **Deploy.** The build creates the tables and seeds the client's rates automatically. Sign in at `https://<project>.vercel.app/login`.
6. After the first login, delete `ADMIN_PASSWORD` from the environment variables.
7. Optional: add the client's domain under **Settings → Domains**.

Every later deploy runs new migrations automatically; existing data is never re-seeded.

## 3. Onboard a new client (≈15 minutes)

1. `npm run brand:new -- acme-interiors`
2. Edit `brands/acme-interiors/brand.config.json`:
   - `business`: name, legal name, address, **stateCode** (GST state code, e.g. `29` Karnataka), GSTIN, invoice/order/quote prefixes
   - `brand`: colours, font; replace `public/brands/acme-interiors/logo.svg` (PNG works too, set `logoPath` to `logo.png`)
   - `locale`: currency and symbol
   - `tax`: GST on/off and rate (**confirm with the client's accountant**)
   - `pricing`: markup or margin method, minimum margin, rounding, advance %, sales discount limit
   - `materials`, `hardwareKits`, `labourStages`, `productTypes`: the client's own costs (the Bangalore figures are only starting points)
   - `salaryFloors`: the minimum-wage table for the client's state and zone
   - `staffRoles`: role names and their skill level (used for the minimum-wage check)
   - `features`: online store, ready-stock store
3. Commit and push.
4. Create a **new Vercel project** from the same repository, with its **own Neon database**, and set `BRAND_ID=acme-interiors`, `AUTH_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Deploy.
5. Sign in, change the password, then enter real opening stock (Materials → purchase), staff and this month's expenses. Walk one enquiry → quote → order → dispatch to confirm prices.

Each client has its own database, so data never mixes. Fix a bug once and every client gets it on their next deploy.

The config file only seeds a client's first database. After that, the owner edits rates in the **Price master**, **Staff** and **Users** screens, and every change is kept in a rate history.

## 4. How every number is calculated

All formulas are pure functions in `src/lib/calc/` and covered by `tests/calc.test.ts`.

| Factor | Formula |
|---|---|
| Area | `raw = width × height × sides × qty`; `charged = max(raw, minSqFt × qty)` |
| Material / sq ft | `Σ avgCost × (1 + wastage%) × qty` for the chosen board + per-sq-ft BOM lines |
| Labour / sq ft | `Σ stage rates of the product × complexity` |
| Fittings | per-item BOM lines (hardware kits), marked up separately |
| Overhead / sq ft | previous complete month(s): `(salaries pro-rated + expenses + depreciation + gateway fees) ÷ sq ft that became ready`; falls back to the default when there is no history |
| Store rate | `round_half_up(cost × (1 + markup%), roundTo)`, or `cost ÷ (1 − margin%)` |
| Quote | `charged × rate + fittings − discount + delivery + installation`; GST split into CGST + SGST, or IGST for other states |
| Margin guard | margin below `minMarginPercent` or discount above the role's limit → admin approval; below cost → blocked for non-admins |
| Worker pay | `sq ft done × (stage rate × complexity)`, the rate snapshotted when the stage starts; balance = earned − payments − advances |
| Stock | weighted-average cost on each purchase; material issued on actual sq ft (+ wastage) when production starts |
| Order profit | actual material + labour (incl. rework) + overhead + gateway fees, compared with the quote line by line |
| Ready stock | `actual cost × markup`, rounded; cannot be edited by hand |
| P&L (month) | revenue = invoices excl. GST; material and labour = actual cost of those invoiced orders; overheads = salaries + expenses + depreciation + fees |
| Break-even | revenue `overheads ÷ gross margin %`; sq ft `overheads ÷ (rate − material − labour per sq ft)` |
| GST summary | output GST (invoices) − input GST (purchases + expenses) |
| Cash flow | customer receipts − supplier, worker, salary and expense payments |
| Minimum wage | `daily floor for the role's skill level × working days`; warning only |

**Check before go-live:** with the sample figures, ₹4.38 lakh of monthly overheads spread over about 1,200 sq ft is about **₹365/sq ft**, not the ₹40 default. Once a month of real salaries, expenses and completed jobs is recorded, prices switch to the real overhead automatically. Look at the Price master after the first month.

## 5. Install on phones (PWA)

The staff app installs like a native app, with its icon on the home screen, full screen and no browser bar.

- **Android (Chrome/Edge):** open the site and tap **Install app** on the login page (or in the menu). Chrome's ⋮ menu → *Install app* works too.
- **iPhone/iPad (Safari):** tap **Install app** for the steps: Share → *Add to Home Screen* → Add.
- The installed app opens at `/admin`. Long-press the icon for shortcuts: Production board, New enquiry, New quote.
- Name, colours and icons come from the brand config and logo (`/app.webmanifest`, `/icons/*`), so every client gets their own branded app with no extra files.
- The service worker (`public/sw.js`) caches only static files and an offline screen. Business data is never stored on the phone.

## 5b. Look and language

The **Teak & Brass** theme comes from `brands/<id>/brand.config.json` (primary `#8A4B22`, dark `#2A1A12`, accent `#D9A441`); grey text is remapped to darker warm tones in `globals.css` so hints and notes stay readable. The menu is grouped (Overview, Sell, Make, Stock, Money, Admin) and highlights the current page.

**Language:** English is the default. The **English | ಕನ್ನಡ** switch on the sign-in screen and at the bottom of the menu saves the choice in the browser for a year. In Kannada the whole interface changes: menus, headings, buttons, labels, help text, placeholders, statuses, messages, dates, report and Tally group names and auto-voucher narrations (`src/lib/i18n.ts`, `src/lib/i18n-kn.ts`). `KannadaDom` translates anything rendered on the page after load. Data you typed (customer, supplier, ledger and item names, notes), emails, document numbers and audit details stay as entered. Tally menu paths and printed GST invoices/bills stay in English. To translate a new string, add it to `KN_MORE` (exact text) or `KN_PATTERNS` (text with numbers or names).

## 6. Roles

| | admin | accounts | cashier | sales | store | supervisor | worker |
|---|---|---|---|---|---|---|---|
| Dashboard, costs, users | ✔ | | | | | | |
| Sale bills, sales returns, receipts on bills | ✔ | ✔ | ✔ | ✔ | | | |
| Purchase bills, purchase returns | ✔ | ✔ | | | ✔ | | |
| Cancel a bill | ✔ | | | | | | |
| Items & stock | ✔ | ✔ | | | ✔ | | |
| Accounts (books, vouchers, reports, GST) | ✔ | ✔ | | | | | |
| Tally import | ✔ | | | | | | |
| P&L (costing), expenses, staff & assets | ✔ | ✔ | | | | | |
| Enquiries, quotes, customers | ✔ | | | ✔ (prices only) | | | |
| Orders | ✔ | | | ✔ | view | view | |
| Production board | ✔ | | | view | | own stages (incl. `qc`) | own jobs |
| Materials & stock | ✔ | | | | ✔ | | |
| Price master | ✔ | | | rates only | | | |
| Ready stock / store | ✔ | | | ✔ | | | |
| Worker ledger | ✔ | | | | | | own only |

Checked on the server in every page, action and API route (`src/lib/permissions.ts`). Every bill, voucher, ledger change and import is in the audit log with the user who did it.

## 7. Billing and accounts

**Billing** (`/admin/billing`): sale bills (walk-in cash customer, existing customer, or a new one), purchase bills (trading items and raw materials), sales returns (credit notes) and purchase returns (debit notes). Lines can be stock items or free text (installation, custom work). GST is CGST + SGST within Karnataka and IGST for other states (from the party's GSTIN/state), rates can be GST-inclusive, totals round to the rupee, and payment can be split across Cash/UPI/Card/Bank. Sale bills share one continuous GST invoice series with order invoices. A printable tax invoice shows HSN-wise tax and the amount in words.

**What each event posts**

| Event | Voucher | Entries |
|---|---|---|
| Sale bill / order dispatch | Sales | Dr customer; Cr Sales A/c, CGST/SGST/IGST, Round Off |
| Purchase bill / material purchase | Purchase | Dr Purchase A/c, Input CGST/SGST/IGST; Cr supplier |
| Sales / purchase return | Credit / Debit Note | reverse of the above; stock comes back / goes out |
| Money received (bill, order advance/balance) | Receipt | Dr cash/bank (per payment mode); Cr customer (gateway fee to Payment Gateway Charges) |
| Money paid (purchase bill, supplier, worker, salary, expense, refund) | Payment | Dr supplier / worker / Salaries / expense ledger (+ input GST); Cr cash/bank |
| Production stage completed | Journal | Dr Piece-rate Wages; Cr the worker's ledger |
| Manual entries | Receipt, Payment, Contra, Journal | entered in **Accounts** |

Customers, suppliers and workers get their own ledger automatically (under Sundry Debtors, Sundry Creditors and Workers (Piece-rate)). Payment modes map to Cash or a bank ledger in **Accounts → Settings**. **Accounts → Re-check & re-post** rebuilds every automatic voucher from the source records (manual vouchers are never touched); deploys do this automatically the first time.

**Reports:** Day Book, ledger statements with running balance, Trial Balance, Trading + Profit & Loss and Balance Sheet in Tally's layout, party-wise and bill-wise outstandings with ageing, GSTR-1 (B2B, B2C, HSN) and GSTR-3B summaries, cash/bank balances. Closing stock = raw materials + trading items at average cost.

**Boards** (`/admin/boards`): read-only Kanban views with a count and total per column. Sales pipeline (New → Contacted → Quoted → Won/Lost), Orders (Open → In production → Ready → Dispatched), Collections (customers by age of oldest unpaid bill), Supplier payments (Overdue / This week / Later), Bills (Unpaid / Part-paid / Paid / Cancelled for a month), Stock (Out / Below reorder / Slow-moving / OK). Each role sees only the boards it has rights to; cards open the record.

**Dummy data** (/admin/dummy-data, admin only): one click fills every flow with test entries (24 customers, 22 items, 24 sale bills, purchases, returns, 29 enquiries → quotes → 14 orders through production and dispatch, stock jobs, expenses, salaries, worker pay, vouchers). Everything is named `Dummy …` and numbered `DUMMY-…` on its own series, so real GST invoice numbers never get gaps. **Clear dummy data** removes all of it, including its stock movements and accounting entries, and leaves real data untouched.

**Moving from Tally:** upload the masters Excel (Groups + Ledgers sheets) in **Accounts → Tally import**. Tally's groups, custom groups, all ledgers, addresses, GSTINs and states are imported; Sundry Debtors become customers and Sundry Creditors become suppliers. Vouchers are not imported: enter opening balances on each ledger (and item/material opening stock) as on your start date. The Trial Balance shows any opening difference until they agree.

## 8. Security

- bcrypt passwords, signed HTTP-only session cookie (12 h), forced password change on first login, and a lockout after 5 failed logins in 15 minutes.
- Changing a password or a user's role signs that user out everywhere.
- Server actions have built-in origin checks (CSRF). Strict security headers and a Content Security Policy are set in `next.config.ts`.
- Mobile numbers are masked in lists. Backups exclude password hashes. Every create, update, approval and stage move is written to the audit log.
