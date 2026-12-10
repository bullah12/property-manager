# Property Management Dashboard

Private web dashboard for landlords and property teams: properties, tenants & tenancies,
lease contracts (uploaded + generated PDFs), income/expense tracking, and
compliance deadlines with reminders.

- Plan: [docs/PLAN.md](docs/PLAN.md) · Build log: [docs/PROGRESS.md](docs/PROGRESS.md)
- Stack: Next.js (App Router) + TypeScript + Prisma + Supabase (local via
  `docker/docker-compose.yml`) + Tailwind/shadcn-ui + TanStack Query.

## Quick start

```bash
npm install
cp .env.example .env
./scripts/dev-bootstrap.sh   # docker stack + migrate + seed
npm run dev                  # http://localhost:3000
```

See docs/PROGRESS.md → "How to run locally" for details and the seeded login.

## Account and portfolio isolation

Every account receives an isolated portfolio (workspace) on first sign-in.
Properties, tenants, tenancies, transactions, files, compliance records,
contractors, notifications and background jobs are all scoped to that
portfolio. Workspace owners can link another existing account from Settings;
linked accounts can switch portfolios there without combining their data.

## Property ownership

Legal owners are workspace-scoped identities. Ownership is an immutable,
effective-dated event ledger: every ownership-changing event stores a complete
allocation totalling 100% with exactly one main landlord. Current and
historical positions are derived from those snapshots, and corrections append
reversal/corrective events instead of overwriting history.

Ownership payments are separate from rent and ordinary expenses. Private
buyer-to-seller payments never create property transaction rows; payments
through property funds create an explicitly linked capital/distribution/share
redemption transaction. This separation is the accounting source for a future
Investment Performance view and owner-level IRR/XIRR calculations.

After pulling the workspace-isolation change, apply the forward-only migration
before starting the application:

```bash
npm run db:migrate
npm run db:generate
```

## Simple and Advanced views

The top bar has a **Simple / Advanced** toggle (remembered per browser).
Simple view hides Investment Performance, Tenants and Contractors from the
sidebar, shows properties as cards with this month's rent status, the next
compliance deadline and one-click actions (record rent, mark compliance done,
quick edit), and trims property pages to Tenancy, Monthly Income and
Compliance. Advanced view is the full app.

## AI-assisted changes

LLM assistants can read a portfolio and propose changes with a scoped,
expiring key from **Settings → AI access**. Nothing is applied until an admin
approves the before/after preview on the **AI changes** page. See
[docs/AI_CHANGES.md](docs/AI_CHANGES.md).

Rent and other payments can record how they were paid (bank transfer, cash,
…) and carry a receipt, from the Simple view's **Record rent** dialog or the
Monthly Income grid.

Requires migrations `0021` and `0022`
(`npm run db:migrate && npm run db:generate`).
