import { z } from "zod";
import { COMPLIANCE_KINDS } from "@/lib/schemas/compliance";
import { createPropertySchema } from "@/lib/schemas/property";
import { dateOnly } from "@/lib/schemas/tenancy";
import { createTransactionSchema } from "@/lib/schemas/transaction";

/**
 * Pure (DB-free) part of LLM change proposals: the operation whitelist,
 * input validation, before/after diffing and drift detection. Kept separate
 * so it is unit-testable without a database.
 *
 * Safety model:
 *  - Agents can only submit operations from this whitelist.
 *  - Each operation is previewed as field-level before → after changes.
 *  - Approval applies only the previewed changes, and refuses if any
 *    previewed "before" value no longer matches the live record.
 */

export const OPERATION_TYPES = [
  "property.update",
  "transaction.create",
  "compliance.create",
  "compliance.complete",
  "compliance.reschedule",
] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

/** High-level property fields an agent may change (no ownership, no archive). */
const propertyChangeFields = createPropertySchema.omit({ ownership: true }).partial().shape;

export const operationInputSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("property.update"),
    propertyId: z.uuid(),
    changes: z
      .strictObject(propertyChangeFields)
      .refine((o) => Object.keys(o).length > 0, "at least one field is required"),
  }),
  z.strictObject({
    type: z.literal("transaction.create"),
    transaction: createTransactionSchema,
  }),
  z.strictObject({
    type: z.literal("compliance.create"),
    propertyId: z.uuid(),
    kind: z.enum(COMPLIANCE_KINDS),
    label: z.string().trim().min(1).max(300),
    dueOn: dateOnly,
    recurrenceMonths: z.number().int().min(1).max(240).nullish(),
  }),
  z.strictObject({
    type: z.literal("compliance.complete"),
    complianceItemId: z.uuid(),
    completedOn: dateOnly,
  }),
  z.strictObject({
    type: z.literal("compliance.reschedule"),
    complianceItemId: z.uuid(),
    dueOn: dateOnly,
  }),
]);
export type OperationInput = z.output<typeof operationInputSchema>;

export const MAX_OPERATIONS_PER_PROPOSAL = 50;

export const proposalInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  rationale: z.string().trim().max(4000).optional(),
  operations: z.array(operationInputSchema).min(1).max(MAX_OPERATIONS_PER_PROPOSAL),
});
export type ProposalInput = z.output<typeof proposalInputSchema>;

export type ValueFormat = "text" | "money" | "date" | "number";

export interface FieldChange {
  field: string;
  label: string;
  format: ValueFormat;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
}

/** What the reviewer sees and what approval applies. Stored as JSON. */
export interface PreparedOperation {
  type: OperationType;
  input: OperationInput;
  targetId: string;
  targetLabel: string;
  summary: string;
  changes: FieldChange[];
  /**
   * Live values that must still hold at approval time (in addition to each
   * change's "before"). Used where the preview depends on more than the
   * fields being changed, e.g. a compliance item still being open.
   */
  guard?: Record<string, string | number | boolean | null>;
  warnings: string[];
}

export const PROPERTY_FIELD_META: Record<string, { label: string; format: ValueFormat }> = {
  nickname: { label: "Nickname", format: "text" },
  addressLine1: { label: "Address line 1", format: "text" },
  addressLine2: { label: "Address line 2", format: "text" },
  city: { label: "City", format: "text" },
  postcode: { label: "Postcode", format: "text" },
  propertyType: { label: "Type", format: "text" },
  bedrooms: { label: "Bedrooms", format: "number" },
  purchasePriceCents: { label: "Purchase price", format: "money" },
  currentMonthlyIncomeCents: { label: "Current monthly income", format: "money" },
  potentialMonthlyIncomeCents: { label: "Potential monthly income", format: "money" },
  incomeBasis: { label: "Income basis", format: "text" },
  ownershipStatus: { label: "Ownership confidence", format: "text" },
  notes: { label: "Notes", format: "text" },
};

type Scalar = string | number | boolean | null;

function norm(v: unknown): Scalar {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return JSON.stringify(v);
}

/**
 * Field-level diff of requested changes against the current record. No-op
 * fields are dropped so the reviewer only sees real changes.
 */
export function diffFields(
  current: Record<string, unknown>,
  requested: Record<string, unknown>,
  meta: Record<string, { label: string; format: ValueFormat }>
): FieldChange[] {
  const out: FieldChange[] = [];
  for (const [field, value] of Object.entries(requested)) {
    if (value === undefined) continue;
    const before = norm(current[field]);
    const after = norm(value);
    if (before === after) continue;
    out.push({
      field,
      label: meta[field]?.label ?? field,
      format: meta[field]?.format ?? "text",
      before,
      after,
    });
  }
  return out;
}

/** Fields whose live value no longer matches the reviewed "before" value. */
export function findDriftedFields(
  changes: Pick<FieldChange, "field" | "before">[],
  current: Record<string, unknown>
): string[] {
  return changes.filter((c) => norm(current[c.field]) !== c.before).map((c) => c.field);
}

export type ProposalStatus = "pending" | "applied" | "rejected" | "failed" | "expired";

/** Pending proposals past their expiry can no longer be approved. */
export function effectiveProposalStatus(
  p: { status: string; expiresAt: Date },
  now = new Date()
): ProposalStatus {
  if (p.status === "pending" && p.expiresAt.getTime() <= now.getTime()) return "expired";
  return p.status as ProposalStatus;
}

export function formatPence(cents: number): string {
  return `£${(cents / 100).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
