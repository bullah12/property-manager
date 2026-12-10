import { ok } from "@/lib/api/respond";
import { agentHandler } from "@/lib/agent-auth";
import { MAX_OPERATIONS_PER_PROPOSAL, OPERATION_TYPES } from "@/lib/change-proposals";
import { PROPOSAL_TTL_DAYS } from "@/lib/change-proposals";
import { todayInTimezone, toDateOnly } from "@/lib/dates";
import { COMPLIANCE_KINDS } from "@/lib/schemas/compliance";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_METHODS } from "@/lib/schemas/transaction";

/**
 * Self-describing entry point for LLM agents: what this token may do and
 * the exact shape of every allowed operation.
 */
export const GET = agentHandler("any", async (_req, { agent }) => {
  return ok({
    workspace: { id: agent.workspace.id, name: agent.workspace.name },
    token: {
      name: agent.token.name,
      scopes: agent.token.scopes,
      expiresAt: agent.token.expiresAt.toISOString(),
    },
    today: toDateOnly(todayInTimezone(agent.timezone)),
    rules: [
      "You cannot change data directly. Submit a proposal; the account owner reviews a before/after preview and approves or rejects it in the app.",
      "Read current data first and use the exact ids it returns.",
      "Money is in pence (integer). £950.00 = 95000.",
      "Dates are YYYY-MM-DD. rentPeriod is the first of the month (YYYY-MM-01).",
      "A proposal is applied all-or-nothing. If the data changes before approval, the proposal fails and you must propose again.",
      `Proposals expire after ${PROPOSAL_TTL_DAYS} days. Max ${MAX_OPERATIONS_PER_PROPOSAL} operations per proposal.`,
      "Only include fields you intend to change. Unknown fields are rejected.",
    ],
    endpoints: {
      "GET /api/agent/v1/properties": "All properties with rent status, tenancies and open compliance items (scope: read)",
      "GET /api/agent/v1/properties/{id}": "One property in detail incl. recent transactions (scope: read)",
      "POST /api/agent/v1/proposals": "Submit a change proposal (scope: propose)",
      "GET /api/agent/v1/proposals": "Your proposals and their status (scope: propose)",
      "GET /api/agent/v1/proposals/{id}": "One of your proposals (scope: propose)",
    },
    operationTypes: OPERATION_TYPES,
    operations: {
      "property.update": {
        description: "Change high-level property fields.",
        example: {
          type: "property.update",
          propertyId: "<uuid>",
          changes: { currentMonthlyIncomeCents: 95000, notes: "Rent reviewed Jan 2027" },
        },
        allowedFields: [
          "nickname", "addressLine1", "addressLine2", "city", "postcode",
          "propertyType (house|flat|hmo|commercial)", "bedrooms", "purchasePriceCents",
          "currentMonthlyIncomeCents", "potentialMonthlyIncomeCents",
          "incomeBasis (gross_property|owner_share)", "ownershipStatus (verified|inferred|pending)", "notes",
        ],
      },
      "transaction.create": {
        description: "Record income or an expense. Rent needs tenancyId and rentPeriod.",
        example: {
          type: "transaction.create",
          transaction: {
            propertyId: "<uuid>",
            tenancyId: "<uuid>",
            direction: "income",
            category: "rent",
            amountCents: 95000,
            occurredOn: "2027-01-03",
            rentPeriod: "2027-01-01",
            paymentMethod: "bank_transfer",
            description: "January rent",
          },
        },
        paymentMethods: PAYMENT_METHODS,
        incomeCategories: INCOME_CATEGORIES,
        expenseCategories: EXPENSE_CATEGORIES,
      },
      "compliance.create": {
        description: "Add a deadline or to-do to a property (e.g. a licence or registration). Use kind 'custom' unless a specific kind fits.",
        example: {
          type: "compliance.create",
          propertyId: "<uuid>",
          kind: "custom",
          label: "Landlord registration form",
          dueOn: "2027-01-31",
          recurrenceMonths: null,
        },
        kinds: COMPLIANCE_KINDS,
      },
      "compliance.complete": {
        description: "Mark a compliance item done. Recurring items roll forward to their next due date.",
        example: { type: "compliance.complete", complianceItemId: "<uuid>", completedOn: "2027-01-05" },
      },
      "compliance.reschedule": {
        description: "Change an open compliance item's due date.",
        example: { type: "compliance.reschedule", complianceItemId: "<uuid>", dueOn: "2027-03-01" },
      },
    },
    proposalShape: {
      title: "Short summary shown to the owner (required)",
      rationale: "Why these changes; cite the source, e.g. 'from bank statement Jan 2027' (optional)",
      operations: "Array of operations as above",
    },
  });
});
