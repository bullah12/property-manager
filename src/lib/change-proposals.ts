import type { ChangeProposal, Prisma, User } from "@prisma/client";
import { ApiError, conflict, notFound } from "@/lib/api/errors";
import {
  diffFields,
  effectiveProposalStatus,
  findDriftedFields,
  formatPence,
  PROPERTY_FIELD_META,
  type FieldChange,
  type OperationInput,
  type PreparedOperation,
  type ProposalInput,
} from "@/lib/change-proposals-core";
import { prisma, requireWorkspaceId } from "@/lib/db";
import { addMonths, parseDateOnly, toDateOnly } from "@/lib/dates";
import { deleteReminder, syncComplianceReminder } from "@/lib/reminders";
import { PAYMENT_METHOD_LABELS } from "@/lib/schemas/transaction";

export * from "@/lib/change-proposals-core";

/** Pending proposals expire so stale suggestions don't linger. */
export const PROPOSAL_TTL_DAYS = 7;
/** Cap on unreviewed proposals per token, so an agent loop can't flood the queue. */
export const MAX_PENDING_PER_TOKEN = 20;

/** Interactive-transaction client of the workspace-scoped (extended) prisma. */
type Tx = Parameters<Extract<Parameters<typeof prisma.$transaction>[0], (...args: never[]) => unknown>>[0];

const PROPERTY_SNAPSHOT_FIELDS = Object.keys(PROPERTY_FIELD_META);

function snapshot(row: Record<string, unknown>, fields: string[]) {
  return Object.fromEntries(fields.map((f) => [f, row[f]]));
}

function complianceSnapshot(item: { dueOn: Date; completedOn: Date | null }) {
  return {
    dueOn: toDateOnly(item.dueOn),
    completedOn: item.completedOn ? toDateOnly(item.completedOn) : null,
  };
}

function opError(index: number, field: string, issue: string): ApiError {
  return new ApiError("VALIDATION_ERROR", `Operation ${index + 1}: ${issue}`, [
    { field: `operations.${index}.${field}`, issue },
  ]);
}

/**
 * Validate every operation against live data and build the reviewer-facing
 * preview. Throws a VALIDATION_ERROR naming the first bad operation, so the
 * agent gets an actionable error rather than a half-accepted proposal.
 */
export async function prepareOperations(
  ops: OperationInput[],
  today: string
): Promise<PreparedOperation[]> {
  const prepared: PreparedOperation[] = [];
  for (const [i, op] of ops.entries()) prepared.push(await prepareOne(op, i, today));
  return prepared;
}

async function prepareOne(op: OperationInput, i: number, today: string): Promise<PreparedOperation> {
  switch (op.type) {
    case "property.update": {
      const property = await prisma.property.findUnique({ where: { id: op.propertyId } });
      if (!property) throw opError(i, "propertyId", "property not found");
      const changes = diffFields(
        snapshot(property, PROPERTY_SNAPSHOT_FIELDS),
        op.changes,
        PROPERTY_FIELD_META
      );
      if (changes.length === 0) {
        throw opError(i, "changes", "every requested value already matches the property");
      }
      return {
        type: op.type,
        input: op,
        targetId: property.id,
        targetLabel: property.nickname,
        summary: `Update ${changes.map((c) => c.label.toLowerCase()).join(", ")}`,
        changes,
        warnings: property.status === "archived" ? ["Property is archived"] : [],
      };
    }

    case "transaction.create": {
      const t = op.transaction;
      if (t.receiptFileId) {
        throw opError(i, "transaction.receiptFileId", "receipts cannot be attached via proposals");
      }
      const property = await prisma.property.findUnique({ where: { id: t.propertyId } });
      if (!property) throw opError(i, "transaction.propertyId", "property not found");
      const warnings: string[] = [];
      let tenantName: string | null = null;
      if (t.tenancyId) {
        const tenancy = await prisma.tenancy.findUnique({
          where: { id: t.tenancyId },
          include: { tenant: true },
        });
        if (!tenancy) throw opError(i, "transaction.tenancyId", "tenancy not found");
        if (tenancy.propertyId !== t.propertyId) {
          throw opError(i, "transaction.tenancyId", "tenancy does not belong to this property");
        }
        tenantName = tenancy.tenant.fullName;
        if (t.rentPeriod) {
          const existing = await prisma.transaction.aggregate({
            _sum: { amountCents: true },
            where: {
              tenancyId: t.tenancyId,
              category: "rent",
              direction: "income",
              rentPeriod: parseDateOnly(t.rentPeriod),
            },
          });
          const already = existing._sum.amountCents ?? 0;
          if (already > 0) {
            warnings.push(
              `${formatPence(already)} rent is already recorded for ${t.rentPeriod.slice(0, 7)}`
            );
          }
        }
      }
      if (t.occurredOn > today) warnings.push("Transaction date is in the future");
      if (property.status === "archived") warnings.push("Property is archived");

      const add = (field: string, label: string, format: FieldChange["format"], after: FieldChange["after"]) =>
        ({ field, label, format, before: null, after }) satisfies FieldChange;
      const changes: FieldChange[] = [
        add("direction", "Direction", "text", t.direction),
        add("category", "Category", "text", t.category),
        add("amountCents", "Amount", "money", t.amountCents),
        add("occurredOn", "Date", "date", t.occurredOn),
      ];
      if (tenantName) changes.push(add("tenant", "Tenant", "text", tenantName));
      if (t.rentPeriod) changes.push(add("rentPeriod", "Rent period", "date", t.rentPeriod));
      if (t.paymentMethod) {
        changes.push(add("paymentMethod", "Paid by", "text", PAYMENT_METHOD_LABELS[t.paymentMethod]));
      }
      if (t.description) changes.push(add("description", "Description", "text", t.description));
      return {
        type: op.type,
        input: op,
        targetId: property.id,
        targetLabel: property.nickname,
        summary: `Record ${formatPence(t.amountCents)} ${t.category.replaceAll("_", " ")} ${t.direction}`,
        changes,
        warnings,
      };
    }

    case "compliance.create": {
      const property = await prisma.property.findUnique({ where: { id: op.propertyId } });
      if (!property) throw opError(i, "propertyId", "property not found");
      const warnings: string[] = [];
      if (property.status === "archived") warnings.push("Property is archived");
      if (op.dueOn < today) warnings.push("Due date is in the past");
      const duplicate = await prisma.complianceItem.findFirst({
        where: {
          propertyId: op.propertyId,
          completedOn: null,
          label: { equals: op.label, mode: "insensitive" },
        },
      });
      if (duplicate) {
        warnings.push(`An open item called "${duplicate.label}" already exists on this property`);
      }
      const add = (field: string, label: string, format: FieldChange["format"], after: FieldChange["after"]) =>
        ({ field, label, format, before: null, after }) satisfies FieldChange;
      const changes: FieldChange[] = [
        add("label", "Task", "text", op.label),
        add("kind", "Kind", "text", op.kind),
        add("dueOn", "Due on", "date", op.dueOn),
        add("recurrenceMonths", "Repeats every (months)", "number", op.recurrenceMonths ?? null),
      ];
      return {
        type: op.type,
        input: op,
        targetId: property.id,
        targetLabel: property.nickname,
        summary: `Add "${op.label}" due ${op.dueOn}`,
        changes,
        warnings,
      };
    }

    case "compliance.complete": {
      const item = await prisma.complianceItem.findUnique({
        where: { id: op.complianceItemId },
        include: { property: true },
      });
      if (!item) throw opError(i, "complianceItemId", "compliance item not found");
      if (item.completedOn) throw opError(i, "complianceItemId", "item is already completed");
      if (op.completedOn > today) {
        throw opError(i, "completedOn", "completion date cannot be in the future");
      }
      const before = complianceSnapshot(item);
      const change: FieldChange =
        item.recurrenceMonths !== null
          ? {
              field: "dueOn",
              label: `Next due (repeats every ${item.recurrenceMonths} months)`,
              format: "date",
              before: before.dueOn,
              after: toDateOnly(addMonths(parseDateOnly(op.completedOn), item.recurrenceMonths)),
            }
          : { field: "completedOn", label: "Completed on", format: "date", before: null, after: op.completedOn };
      return {
        type: op.type,
        input: op,
        targetId: item.id,
        targetLabel: `${item.label} · ${item.property.nickname}`,
        summary: `Mark "${item.label}" done on ${op.completedOn}`,
        changes: [change],
        guard: before,
        warnings: [],
      };
    }

    case "compliance.reschedule": {
      const item = await prisma.complianceItem.findUnique({
        where: { id: op.complianceItemId },
        include: { property: true },
      });
      if (!item) throw opError(i, "complianceItemId", "compliance item not found");
      if (item.completedOn) throw opError(i, "complianceItemId", "item is already completed");
      const before = complianceSnapshot(item);
      const changes = diffFields(before, { dueOn: op.dueOn }, {
        dueOn: { label: "Due on", format: "date" },
      });
      if (changes.length === 0) throw opError(i, "dueOn", "item is already due on that date");
      return {
        type: op.type,
        input: op,
        targetId: item.id,
        targetLabel: `${item.label} · ${item.property.nickname}`,
        summary: `Move "${item.label}" due date to ${op.dueOn}`,
        changes,
        guard: before,
        warnings: op.dueOn < today ? ["New due date is in the past"] : [],
      };
    }
  }
}

function driftError(op: PreparedOperation, fields: string[]): ApiError {
  return conflict(
    `"${op.targetLabel}" changed since this proposal was made (${fields.join(", ")}). ` +
      "Ask the assistant to propose again from current data."
  );
}

function checkGuard(op: PreparedOperation, current: Record<string, unknown>) {
  const expected = Object.entries(op.guard ?? {}).map(([field, before]) => ({ field, before }));
  const drifted = findDriftedFields(expected, current);
  if (drifted.length) throw driftError(op, drifted);
}

async function applyOne(tx: Tx, op: PreparedOperation): Promise<void> {
  const input = op.input;
  switch (input.type) {
    case "property.update": {
      const property = await tx.property.findUnique({ where: { id: input.propertyId } });
      if (!property) throw conflict(`Property "${op.targetLabel}" no longer exists`);
      const drifted = findDriftedFields(op.changes, snapshot(property, PROPERTY_SNAPSHOT_FIELDS));
      if (drifted.length) throw driftError(op, drifted);
      // Apply exactly the reviewed values, not the raw agent input.
      await tx.property.update({
        where: { id: property.id },
        data: Object.fromEntries(op.changes.map((c) => [c.field, c.after])),
      });
      return;
    }

    case "transaction.create": {
      const t = input.transaction;
      const property = await tx.property.findUnique({ where: { id: t.propertyId } });
      if (!property) throw conflict(`Property "${op.targetLabel}" no longer exists`);
      if (t.tenancyId) {
        const tenancy = await tx.tenancy.findUnique({ where: { id: t.tenancyId } });
        if (!tenancy || tenancy.propertyId !== t.propertyId) {
          throw conflict(`Tenancy for "${op.targetLabel}" no longer matches`);
        }
      }
      await tx.transaction.create({
        data: {
          workspaceId: requireWorkspaceId(),
          propertyId: t.propertyId,
          tenancyId: t.tenancyId ?? null,
          direction: t.direction,
          category: t.category,
          amountCents: t.amountCents,
          occurredOn: parseDateOnly(t.occurredOn),
          description: t.description ?? null,
          rentPeriod: t.rentPeriod ? parseDateOnly(t.rentPeriod) : null,
          paymentMethod: t.paymentMethod ?? null,
        },
      });
      return;
    }

    case "compliance.create": {
      const property = await tx.property.findUnique({ where: { id: input.propertyId } });
      if (!property) throw conflict(`Property "${op.targetLabel}" no longer exists`);
      const created = await tx.complianceItem.create({
        data: {
          workspaceId: requireWorkspaceId(),
          propertyId: input.propertyId,
          kind: input.kind,
          label: input.label,
          dueOn: parseDateOnly(input.dueOn),
          recurrenceMonths: input.recurrenceMonths ?? null,
        },
      });
      await syncComplianceReminder(tx, created);
      return;
    }

    case "compliance.reschedule": {
      const item = await tx.complianceItem.findUnique({ where: { id: input.complianceItemId } });
      if (!item) throw conflict(`"${op.targetLabel}" no longer exists`);
      checkGuard(op, complianceSnapshot(item));
      const updated = await tx.complianceItem.update({
        where: { id: item.id },
        data: { dueOn: parseDateOnly(input.dueOn) },
      });
      await syncComplianceReminder(tx, updated);
      return;
    }

    case "compliance.complete": {
      const item = await tx.complianceItem.findUnique({ where: { id: input.complianceItemId } });
      if (!item) throw conflict(`"${op.targetLabel}" no longer exists`);
      checkGuard(op, complianceSnapshot(item));
      // Same rollover semantics as completeComplianceItem (§5.2).
      const completedOn = parseDateOnly(input.completedOn);
      if (item.recurrenceMonths !== null) {
        const updated = await tx.complianceItem.update({
          where: { id: item.id },
          data: { dueOn: addMonths(completedOn, item.recurrenceMonths), completedOn: null },
        });
        await syncComplianceReminder(tx, updated);
        await tx.reminder.updateMany({
          where: { subjectType: "compliance_item", subjectId: item.id },
          data: { lastNotifiedLead: null },
        });
      } else {
        await tx.complianceItem.update({ where: { id: item.id }, data: { completedOn } });
        await deleteReminder(tx, "compliance_item", item.id);
      }
      return;
    }
  }
}

class AlreadyDecided extends Error {}

/**
 * Apply a pending proposal on behalf of a signed-in admin. All operations
 * succeed together or none do. A drifted or invalid proposal is marked
 * failed so it can't be approved later against data the admin never saw.
 */
export async function approveProposal(id: string, userId: string, note?: string) {
  const proposal = await prisma.changeProposal.findUnique({ where: { id } });
  if (!proposal) throw notFound("Change proposal");
  const status = effectiveProposalStatus(proposal);
  if (status === "expired") {
    await prisma.changeProposal.updateMany({
      where: { id, status: "pending" },
      data: { status: "expired" },
    });
    throw conflict("This proposal has expired. Ask the assistant to propose again.");
  }
  if (status !== "pending") throw conflict(`This proposal is already ${status}`);

  const ops = proposal.operations as unknown as PreparedOperation[];
  const decided = { decidedAt: new Date(), decidedByUserId: userId, decisionNote: note ?? null };
  try {
    await prisma.$transaction(async (tx) => {
      // Claim first: a double-click or a second admin can't apply it twice.
      const claimed = await tx.changeProposal.updateMany({
        where: { id, status: "pending" },
        data: { status: "applied", ...decided },
      });
      if (claimed.count !== 1) throw new AlreadyDecided();
      for (const op of ops) await applyOne(tx, op);
    });
  } catch (err) {
    if (err instanceof AlreadyDecided) throw conflict("This proposal was already decided");
    if (!(err instanceof ApiError)) console.error(`[change-proposal ${id}] apply failed`, err);
    const message = err instanceof ApiError ? err.message : "The changes could not be applied";
    await prisma.changeProposal.updateMany({
      where: { id, status: "pending" },
      data: { status: "failed", error: message, ...decided },
    });
    throw conflict(message);
  }
  return prisma.changeProposal.findUniqueOrThrow({ where: { id }, include: { decidedBy: true } });
}

export async function rejectProposal(id: string, userId: string, note?: string) {
  const res = await prisma.changeProposal.updateMany({
    where: { id, status: "pending" },
    data: {
      status: "rejected",
      decidedAt: new Date(),
      decidedByUserId: userId,
      decisionNote: note ?? null,
    },
  });
  if (res.count === 0) {
    const existing = await prisma.changeProposal.findUnique({ where: { id } });
    if (!existing) throw notFound("Change proposal");
    throw conflict(`This proposal is already ${effectiveProposalStatus(existing)}`);
  }
  return prisma.changeProposal.findUniqueOrThrow({ where: { id }, include: { decidedBy: true } });
}

export async function createProposal(opts: {
  input: ProposalInput;
  tokenId: string;
  sourceLabel: string;
  today: string;
}) {
  const pending = await prisma.changeProposal.count({
    where: { tokenId: opts.tokenId, status: "pending", expiresAt: { gt: new Date() } },
  });
  if (pending >= MAX_PENDING_PER_TOKEN) {
    throw new ApiError(
      "RATE_LIMITED",
      `This token already has ${pending} proposals awaiting review. Wait for the owner to review them.`
    );
  }
  const prepared = await prepareOperations(opts.input.operations, opts.today);
  return prisma.changeProposal.create({
    data: {
      workspaceId: requireWorkspaceId(),
      tokenId: opts.tokenId,
      sourceLabel: opts.sourceLabel,
      title: opts.input.title,
      rationale: opts.input.rationale ?? null,
      operations: prepared as unknown as Prisma.InputJsonValue,
      expiresAt: new Date(Date.now() + PROPOSAL_TTL_DAYS * 86_400_000),
    },
  });
}

export function serializeProposal(p: ChangeProposal & { decidedBy?: User | null }) {
  return {
    id: p.id,
    title: p.title,
    rationale: p.rationale,
    sourceLabel: p.sourceLabel,
    status: effectiveProposalStatus(p),
    operations: p.operations as unknown as PreparedOperation[],
    decidedAt: p.decidedAt?.toISOString() ?? null,
    decidedBy: p.decidedBy ? { id: p.decidedBy.id, displayName: p.decidedBy.displayName } : null,
    decisionNote: p.decisionNote,
    error: p.error,
    expiresAt: p.expiresAt.toISOString(),
    createdAt: p.createdAt.toISOString(),
  };
}

export type ChangeProposalDto = ReturnType<typeof serializeProposal>;
