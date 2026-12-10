# AI-assisted changes (propose → review → approve)

External LLM assistants (Claude Code, ChatGPT, a script, etc.) can read a
portfolio and **suggest** changes. They can never apply them. A workspace
admin reviews a field-by-field before/after preview on the **AI changes** page
and approves or rejects it.

## Safety model

| Guarantee | How |
| --- | --- |
| You choose who has access | Admin creates a key in **Settings → AI access**. Keys are per-portfolio, expire (1–90 days) and can be revoked instantly. Only a SHA-256 hash is stored. |
| Least privilege | Scopes: `read` (view data) and `propose` (submit suggestions). There is no scope that applies changes. |
| Grant follows the grantor | A key stops working if the admin who created it loses admin access. |
| Only whitelisted operations | `property.update`, `transaction.create`, `compliance.create`, `compliance.complete`, `compliance.reschedule`. Unknown fields are rejected, not ignored. Ownership, deletes, archiving, tenancies and files are out of scope. |
| You see exactly what will change | Each operation is validated against live data at submission and stored as a before → after preview, with warnings (e.g. rent already recorded for that month). |
| What you approve is what's applied | Approval re-checks every previewed "before" value. If anything changed in the meantime, the proposal fails and nothing is written. |
| All-or-nothing | All operations in a proposal apply in one database transaction. |
| No double-apply | The proposal is claimed atomically (`pending → applied`) inside the transaction. |
| No flooding | Max 20 unreviewed proposals per key and 50 operations per proposal; proposals expire after 7 days. |
| Workspace isolation | Tokens and proposals are workspace-scoped models in `src/lib/db.ts`; the agent API runs inside the token's workspace. |

## Using it with an LLM

1. Settings → AI access → name it, tick permissions, pick an expiry → **Grant access**.
2. Copy the generated instructions into your assistant (they include the key).
3. Ask for what you want, e.g. *"Record January rent for every property that's
   been paid according to this bank statement"*.
4. Open **AI changes** (sidebar badge shows pending count), review, approve or reject.

## Agent API

Base: `/api/agent/v1`, header `Authorization: Bearer pmk_…`

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/context` | any | Rules, today's date, and the exact shape of every operation |
| GET | `/properties?status=active\|archived\|all` | read | Properties with rent status, tenancies, open compliance items |
| GET | `/properties/{id}` | read | One property plus last 25 transactions |
| POST | `/proposals` | propose | Submit `{ title, rationale?, operations[] }` |
| GET | `/proposals`, `/proposals/{id}` | propose | Status of this key's proposals (and your decision note) |

```bash
curl -s -H "Authorization: Bearer $PM_KEY" http://localhost:3000/api/agent/v1/context

curl -s -X POST http://localhost:3000/api/agent/v1/proposals \
  -H "Authorization: Bearer $PM_KEY" -H "Content-Type: application/json" \
  -d '{
    "title": "Update rent after January review",
    "rationale": "New AST signed 2027-01-02 at £975/month",
    "operations": [
      { "type": "property.update", "propertyId": "<uuid>",
        "changes": { "currentMonthlyIncomeCents": 97500 } }
    ]
  }'
```

Approving and rejecting is only possible through the signed-in app
(`POST /api/v1/change-proposals/{id}/approve|reject`), which uses the
Supabase session and requires the owner/admin role. Agent keys are not
accepted there.

## Adding a new operation type

1. Add the schema to `operationInputSchema` in `src/lib/change-proposals-core.ts`.
2. Add a `prepareOne` case (validate + build preview + `guard` for any value the
   preview depends on) and an `applyOne` case (re-check, then write) in
   `src/lib/change-proposals.ts`.
3. Describe it in `src/app/api/agent/v1/context/route.ts` and add tests in
   `tests/change-proposals.test.ts`.
