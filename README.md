# HAFE Backend (Node + Express + MySQL + Chapa)

This is a new service — it replaces Supabase for **auth, billing, plans, and
tables** only, in this first slice. Other features in the existing frontend
(POS, orders, kitchen, inventory, CRM, reservations) still call Supabase and
will need the same migration pattern applied later.

## 1. Install

```bash
cd hafe-backend
npm install
cp .env.example .env
```

Fill in `.env`:
- `DB_*` — your MySQL connection.
- `JWT_SECRET` — any long random string.
- `CHAPA_SECRET_KEY` — from https://dashboard.chapa.co → Settings → API Keys
  (use the **test** key first, switch to **live** only after you've tested the
  full flow end to end).
- `CHAPA_WEBHOOK_SECRET` — set the same value in the Chapa dashboard's
  webhook configuration, pointed at `CHAPA_CALLBACK_URL`.

## 2. Create the database

```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS hafe"
npm run migrate
```

This creates all tables and seeds the three plans:

| Plan    | Price  | Max tables |
|---------|--------|------------|
| Starter | 37     | 6          |
| Growth  | 45     | 10         |
| Pro     | 51     | 15         |

Prices are stored in `ETB` by default (Chapa's native currency) — change the
`currency` column in `db/schema.sql` if you have Chapa's USD/international
processing enabled for your account.

## 3. Run

```bash
npm run dev
```

Server starts on `http://localhost:4000`. The deactivation sweep (the job
that auto-suspends restaurants that miss a renewal payment) runs once at
startup and then daily at 02:00.

## Important design decision: how "add your card" actually works

Chapa is a **checkout/charge gateway** — it does not have a Stripe-style
"save a card, charge $0" primitive. So a literal "enter your card, get 14
free days, we charge you later" flow isn't something Chapa can do.

What's implemented instead, and what you're shipping to restaurants:

1. At signup, after picking a plan, the owner is sent to a real Chapa
   checkout and **is charged the plan price immediately**. That charge is
   what stands in for "adding a card."
2. On successful payment, the subscription becomes `active` with a
   **14-day money-back window** (`trial_ends_at`) — an operational/support
   concept, not a delayed charge — and a `current_period_end` 30 days out.
3. The daily job (`src/jobs/deactivateExpired.js`) marks a subscription
   `past_due` once `current_period_end` passes, and **suspends the
   restaurant** (blocks everything except the billing page) after a
   3-day grace period if it's still unpaid — this is your "deactivate if
   they don't pay" requirement.

If you want true silent recurring billing later, Chapa's direct-charge
recurring support is limited/regional — worth confirming current
capabilities with Chapa support before promising it to customers.

## API summary

| Method | Path                     | Purpose |
|--------|--------------------------|---------|
| POST   | `/api/auth/signup`       | Create owner + restaurant (status `pending_payment`) |
| POST   | `/api/auth/login`        | Sets session cookie |
| POST   | `/api/auth/logout`       | Clears session cookie |
| GET    | `/api/auth/me`           | Current user + restaurant + subscription |
| GET    | `/api/plans`             | Public plan list for the signup wizard |
| POST   | `/api/billing/checkout`  | Starts a Chapa checkout for a chosen plan |
| POST   | `/api/billing/webhook`   | Chapa server-to-server payment confirmation |
| GET    | `/api/billing/status`    | Poll subscription/restaurant status |
| GET    | `/api/tables`            | List tables + plan limit |
| POST   | `/api/tables`            | Add a table (blocked once at plan limit) |
| DELETE | `/api/tables/:id`        | Soft-delete a table (frees a slot) |
| PATCH  | `/api/settings/profile`  | Update name/phone/email |
| PATCH  | `/api/settings/password` | Change password |
| PATCH  | `/api/settings/theme`    | Set light/dark theme |
