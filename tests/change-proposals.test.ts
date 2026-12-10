import assert from "node:assert/strict";
import test from "node:test";
import {
  diffFields,
  effectiveProposalStatus,
  findDriftedFields,
  operationInputSchema,
  PROPERTY_FIELD_META,
  proposalInputSchema,
} from "../src/lib/change-proposals-core";
import {
  AGENT_TOKEN_PREFIX,
  generateAgentToken,
  hashAgentToken,
  parseBearer,
  tokenState,
} from "../src/lib/agent-auth";
import { scopeWorkspaceArgs } from "../src/lib/db";
import { rollUpRentStatus } from "../src/lib/property-quick-view";

const PROPERTY = "11111111-1111-4111-8111-111111111111";
const TENANCY = "22222222-2222-4222-8222-222222222222";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

// ---- operation whitelist -------------------------------------------------

test("accepts a whitelisted property update", () => {
  const r = operationInputSchema.safeParse({
    type: "property.update",
    propertyId: PROPERTY,
    changes: { currentMonthlyIncomeCents: 95000, notes: "Rent reviewed" },
  });
  assert.equal(r.success, true);
});

test("rejects unknown operation types", () => {
  const r = operationInputSchema.safeParse({ type: "property.delete", propertyId: PROPERTY });
  assert.equal(r.success, false);
});

test("rejects fields outside the whitelist instead of silently dropping them", () => {
  for (const changes of [{ status: "archived" }, { workspaceId: B }, { ownership: {} }]) {
    const r = operationInputSchema.safeParse({ type: "property.update", propertyId: PROPERTY, changes });
    assert.equal(r.success, false, `accepted ${JSON.stringify(changes)}`);
  }
  const extraTopLevel = operationInputSchema.safeParse({
    type: "compliance.reschedule",
    complianceItemId: PROPERTY,
    dueOn: "2027-01-01",
    completedOn: "2027-01-01",
  });
  assert.equal(extraTopLevel.success, false);
});

test("rejects an empty property update", () => {
  const r = operationInputSchema.safeParse({ type: "property.update", propertyId: PROPERTY, changes: {} });
  assert.equal(r.success, false);
});

test("transaction rules match the normal API (rent needs tenancy and period)", () => {
  const base = {
    propertyId: PROPERTY,
    direction: "income",
    category: "rent",
    amountCents: 95000,
    occurredOn: "2027-01-03",
  };
  assert.equal(
    operationInputSchema.safeParse({ type: "transaction.create", transaction: base }).success,
    false
  );
  assert.equal(
    operationInputSchema.safeParse({
      type: "transaction.create",
      transaction: { ...base, tenancyId: TENANCY, rentPeriod: "2027-01-01" },
    }).success,
    true
  );
  assert.equal(
    operationInputSchema.safeParse({
      type: "transaction.create",
      transaction: { ...base, direction: "expense", category: "rent" },
    }).success,
    false
  );
});

test("compliance.create accepts known kinds only", () => {
  const base = { type: "compliance.create", propertyId: PROPERTY, label: "Landlord registration", dueOn: "2027-01-31" };
  assert.equal(operationInputSchema.safeParse({ ...base, kind: "custom" }).success, true);
  assert.equal(operationInputSchema.safeParse({ ...base, kind: "custom", recurrenceMonths: 12 }).success, true);
  assert.equal(operationInputSchema.safeParse({ ...base, kind: "made_up" }).success, false);
  assert.equal(operationInputSchema.safeParse({ ...base, kind: "custom", label: " " }).success, false);
});

test("transactions accept a known payment method only", () => {
  const tx = {
    propertyId: PROPERTY,
    tenancyId: TENANCY,
    direction: "income",
    category: "rent",
    amountCents: 105000,
    occurredOn: "2026-11-14",
    rentPeriod: "2026-10-01",
  };
  for (const paymentMethod of ["cash", "bank_transfer", null, undefined]) {
    assert.equal(
      operationInputSchema.safeParse({ type: "transaction.create", transaction: { ...tx, paymentMethod } }).success,
      true,
      `rejected ${paymentMethod}`
    );
  }
  assert.equal(
    operationInputSchema.safeParse({ type: "transaction.create", transaction: { ...tx, paymentMethod: "bitcoin" } }).success,
    false
  );
});

test("proposal needs a title and 1..50 operations", () => {
  const op = { type: "compliance.reschedule", complianceItemId: PROPERTY, dueOn: "2027-01-01" };
  assert.equal(proposalInputSchema.safeParse({ title: "x", operations: [] }).success, false);
  assert.equal(proposalInputSchema.safeParse({ title: " ", operations: [op] }).success, false);
  assert.equal(
    proposalInputSchema.safeParse({ title: "x", operations: Array(51).fill(op) }).success,
    false
  );
  assert.equal(proposalInputSchema.safeParse({ title: "x", operations: [op] }).success, true);
});

// ---- preview + drift ---------------------------------------------------

test("diff shows only real changes with labels and formats", () => {
  const current = { nickname: "Flat 1", currentMonthlyIncomeCents: 90000, notes: null };
  const changes = diffFields(
    current,
    { nickname: "Flat 1", currentMonthlyIncomeCents: 95000, notes: undefined },
    PROPERTY_FIELD_META
  );
  assert.deepEqual(changes, [
    {
      field: "currentMonthlyIncomeCents",
      label: "Current monthly income",
      format: "money",
      before: 90000,
      after: 95000,
    },
  ]);
});

test("clearing a value to null is a change; null to null is not", () => {
  assert.equal(diffFields({ notes: "x" }, { notes: null }, PROPERTY_FIELD_META).length, 1);
  assert.equal(diffFields({ notes: null }, { notes: null }, PROPERTY_FIELD_META).length, 0);
  assert.equal(diffFields({ notes: undefined }, { notes: null }, PROPERTY_FIELD_META).length, 0);
});

test("drift detection blocks approval when reviewed values changed", () => {
  const reviewed = [{ field: "currentMonthlyIncomeCents", before: 90000 }];
  assert.deepEqual(findDriftedFields(reviewed, { currentMonthlyIncomeCents: 90000 }), []);
  assert.deepEqual(findDriftedFields(reviewed, { currentMonthlyIncomeCents: 91000 }), [
    "currentMonthlyIncomeCents",
  ]);
  // Dates compare as YYYY-MM-DD, matching how previews store them.
  assert.deepEqual(
    findDriftedFields([{ field: "dueOn", before: "2027-01-01" }], {
      dueOn: new Date("2027-01-01T00:00:00Z"),
    }),
    []
  );
});

test("pending proposals past expiry are treated as expired", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  assert.equal(
    effectiveProposalStatus({ status: "pending", expiresAt: new Date("2027-01-09T00:00:00Z") }, now),
    "expired"
  );
  assert.equal(
    effectiveProposalStatus({ status: "pending", expiresAt: new Date("2027-01-11T00:00:00Z") }, now),
    "pending"
  );
  assert.equal(
    effectiveProposalStatus({ status: "applied", expiresAt: new Date("2027-01-09T00:00:00Z") }, now),
    "applied"
  );
});

// ---- agent tokens -------------------------------------------------------

test("tokens are random, prefixed and stored only as a hash", () => {
  const a = generateAgentToken();
  const b = generateAgentToken();
  assert.ok(a.token.startsWith(AGENT_TOKEN_PREFIX));
  assert.notEqual(a.token, b.token);
  assert.equal(a.hash, hashAgentToken(a.token));
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.ok(!a.hash.includes(a.token));
  assert.equal(a.prefix, a.token.slice(0, 12));
  assert.ok(a.token.length > 40);
});

test("bearer parsing", () => {
  assert.equal(parseBearer("Bearer pmk_abc"), "pmk_abc");
  assert.equal(parseBearer("bearer   pmk_abc  "), "pmk_abc");
  assert.equal(parseBearer("Basic pmk_abc"), null);
  assert.equal(parseBearer(null), null);
});

test("token state honours revocation and expiry", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  const future = new Date("2027-02-01T00:00:00Z");
  const past = new Date("2027-01-01T00:00:00Z");
  assert.equal(tokenState({ revokedAt: null, expiresAt: future }, now), "active");
  assert.equal(tokenState({ revokedAt: null, expiresAt: past }, now), "expired");
  assert.equal(tokenState({ revokedAt: past, expiresAt: future }, now), "revoked");
});

test("tokens and proposals are workspace scoped", () => {
  for (const model of ["AgentAccessToken", "ChangeProposal", "TenancyRentChange"]) {
    const args = { where: { id: "x", workspaceId: B } };
    scopeWorkspaceArgs(model, "findMany", args, A);
    assert.equal(args.where.workspaceId, A, `${model} was not scoped`);
  }
});

// ---- quick view ---------------------------------------------------------

test("property rent status shows the most urgent tenancy", () => {
  assert.equal(rollUpRentStatus([]), "vacant");
  assert.equal(rollUpRentStatus(["paid", "paid"]), "paid");
  assert.equal(rollUpRentStatus(["paid", "upcoming"]), "upcoming");
  assert.equal(rollUpRentStatus(["paid", "overdue", "partial"]), "overdue");
  assert.equal(rollUpRentStatus(["due", "partial"]), "partial");
});
