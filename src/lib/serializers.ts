import type {
  ComplianceItem,
  TenancyRentChange,
  Contract,
  Contractor,
  ContractorReview,
  File,
  Job,
  Notification,
  OwnershipEvent,
  OwnershipEventAllocation,
  OwnershipNote,
  OwnershipPayment,
  Owner,
  Property,
  Reminder,
  Tenancy,
  Tenant,
  Transaction,
  User,
  UserSettings,
} from "@prisma/client";
import { toDateOnly } from "@/lib/dates";

export const CURRENCY = "gbp";

/** API JSON is camelCase; timestamps ISO-8601 UTC (PLAN.md §6). */

export function serializeUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    timezone: user.timezone,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

type Allocation = OwnershipEventAllocation & { owner: Owner };
type EventWithAllocations = OwnershipEvent & { allocations: Allocation[] };
type PropertyWithOwnerships = Property & {
  ownershipEvents: EventWithAllocations[];
};

export function serializePropertyOwnership(row: Allocation, event: OwnershipEvent) {
  return {
    id: `${event.id}:${row.ownerId}`,
    eventId: event.id,
    ownerId: row.ownerId,
    fullName: row.owner.fullName,
    address: row.owner.address,
    phone: row.owner.phone,
    email: row.owner.email,
    ownershipPercentage: Number(row.ownershipPercentage),
    isMainLandlord: row.isMainLandlord,
    effectiveFrom: toDateOnly(event.effectiveDate),
    createdAt: event.recordedAt.toISOString(),
    updatedAt: event.recordedAt.toISOString(),
  };
}

export function serializeProperty(p: PropertyWithOwnerships) {
  const currentEvent = p.ownershipEvents[0] ?? null;
  const ownerships = currentEvent
    ? currentEvent.allocations.map((row) => serializePropertyOwnership(row, currentEvent))
    : [];
  const mainLandlord = ownerships.find((owner) => owner.isMainLandlord) ?? null;
  return {
    id: p.id,
    nickname: p.nickname,
    addressLine1: p.addressLine1,
    addressLine2: p.addressLine2,
    city: p.city,
    postcode: p.postcode,
    propertyType: p.propertyType,
    bedrooms: p.bedrooms,
    purchasePriceCents: p.purchasePriceCents,
    currentMonthlyIncomeCents: p.currentMonthlyIncomeCents,
    potentialMonthlyIncomeCents: p.potentialMonthlyIncomeCents,
    incomeBasis: p.incomeBasis,
    ownershipStatus: p.ownershipStatus,
    ownershipMode: ownerships.length === 1 ? "sole" : "shared",
    currentOwnershipEventId: currentEvent?.id ?? null,
    ownerships,
    mainLandlord,
    currency: CURRENCY,
    notes: p.notes,
    status: p.status,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

type PaymentWithParties = OwnershipPayment & {
  payer?: Owner | null;
  recipient?: Owner | null;
  documentFile?: File | null;
};

export function serializeOwnershipPayment(payment: PaymentWithParties) {
  const today = new Date().toISOString().slice(0, 10);
  const dueOn = payment.dueOn ? toDateOnly(payment.dueOn) : null;
  const status = payment.status !== "paid" && payment.status !== "cancelled" && dueOn && dueOn < today
    ? "overdue"
    : payment.status;
  return {
    id: payment.id,
    eventId: payment.eventId,
    kind: payment.kind,
    payerOwnerId: payment.payerOwnerId,
    payerName: payment.payer?.fullName ?? null,
    recipientOwnerId: payment.recipientOwnerId,
    recipientName: payment.recipient?.fullName ?? null,
    amountDueCents: Number(payment.amountDueCents),
    amountPaidCents: Number(payment.amountPaidCents),
    outstandingCents: Number(payment.amountDueCents - payment.amountPaidCents),
    currency: payment.currency,
    dueOn,
    paidOn: payment.paidOn ? toDateOnly(payment.paidOn) : null,
    status,
    paymentMethod: payment.paymentMethod,
    reference: payment.reference,
    throughPropertyFunds: payment.throughPropertyFunds,
    propertyFundDirection: payment.propertyFundDirection,
    notes: payment.notes,
    documentFileId: payment.documentFileId,
    transactionId: payment.transactionId,
    createdAt: payment.createdAt.toISOString(),
  };
}

export function serializeOwnershipEvent(
  event: OwnershipEvent & {
    allocations: Allocation[];
    seller?: Owner | null;
    buyer?: Owner | null;
    recordedBy?: User | null;
    payments?: PaymentWithParties[];
  }
) {
  const payments = (event.payments ?? []).map(serializeOwnershipPayment);
  return {
    id: event.id,
    eventType: event.eventType,
    transferType: event.transferType,
    effectiveDate: toDateOnly(event.effectiveDate),
    legalCompletionDate: event.legalCompletionDate ? toDateOnly(event.legalCompletionDate) : null,
    recordedAt: event.recordedAt.toISOString(),
    recordedByName: event.recordedBy?.displayName ?? "System migration",
    sellerOwnerId: event.sellerOwnerId,
    sellerName: event.seller?.fullName ?? null,
    buyerOwnerId: event.buyerOwnerId,
    buyerName: event.buyer?.fullName ?? null,
    percentageTransferred: event.percentageTransferred == null ? null : Number(event.percentageTransferred),
    agreedValueCents: event.agreedValueCents == null ? null : Number(event.agreedValueCents),
    currency: event.currency,
    paymentTreatment: event.paymentTreatment,
    beforeSnapshot: event.beforeSnapshot,
    afterSnapshot: event.afterSnapshot,
    reason: event.reason,
    notes: event.notes,
    reversesEventId: event.reversesEventId,
    documentFileId: event.documentFileId,
    allocations: event.allocations.map((row) => serializePropertyOwnership(row, event)),
    payments,
    totalPaidCents: payments.reduce((sum, payment) => sum + payment.amountPaidCents, 0),
    outstandingCents: event.agreedValueCents != null
      ? Math.max(0, Number(event.agreedValueCents) - payments.reduce((sum, payment) => sum + payment.amountPaidCents, 0))
      : payments.reduce((sum, payment) => sum + Math.max(0, payment.outstandingCents), 0),
  };
}

export function serializeOwnershipNote(note: OwnershipNote & { owner?: Owner | null; author?: User | null }) {
  return {
    id: note.id,
    ownerId: note.ownerId,
    ownerName: note.owner?.fullName ?? null,
    eventId: note.eventId,
    paymentId: note.paymentId,
    title: note.title,
    noteText: note.noteText,
    noteDate: toDateOnly(note.noteDate),
    authorName: note.author?.displayName ?? "System",
    sensitivity: note.sensitivity,
    reviewOn: note.reviewOn ? toDateOnly(note.reviewOn) : null,
    documentFileId: note.documentFileId,
    createdAt: note.createdAt.toISOString(),
  };
}

export function serializeTenant(t: Tenant) {
  return {
    id: t.id,
    fullName: t.fullName,
    email: t.email,
    phone: t.phone,
    notes: t.notes,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function serializeContractor(c: Contractor) {
  return {
    id: c.id,
    businessName: c.businessName,
    contactName: c.contactName,
    trade: c.trade,
    email: c.email,
    phone: c.phone,
    website: c.website,
    serviceArea: c.serviceArea,
    registrationNumber: c.registrationNumber,
    notes: c.notes,
    status: c.status,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export function serializeContractorReview(review: ContractorReview) {
  return {
    id: review.id,
    contractorId: review.contractorId,
    rating: review.rating,
    reviewedOn: toDateOnly(review.reviewedOn),
    workDescription: review.workDescription,
    comments: review.comments,
    wouldHireAgain: review.wouldHireAgain,
    createdAt: review.createdAt.toISOString(),
    updatedAt: review.updatedAt.toISOString(),
  };
}

export function serializeTenancy(
  t: Tenancy & { tenant?: Tenant; property?: Property; rentChanges?: TenancyRentChange[] }
) {
  return {
    id: t.id,
    propertyId: t.propertyId,
    tenantId: t.tenantId,
    startDate: toDateOnly(t.startDate),
    endDate: t.endDate ? toDateOnly(t.endDate) : null,
    endedOn: t.endedOn ? toDateOnly(t.endedOn) : null,
    rentAmountCents: t.rentAmountCents,
    rentDueDay: t.rentDueDay,
    depositAmountCents: t.depositAmountCents,
    depositScheme: t.depositScheme,
    depositReference: t.depositReference,
    currency: CURRENCY,
    status: t.status,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(t.tenant
      ? { tenant: { id: t.tenant.id, fullName: t.tenant.fullName, email: t.tenant.email, phone: t.tenant.phone } }
      : {}),
    ...(t.property
      ? { property: { id: t.property.id, nickname: t.property.nickname, status: t.property.status } }
      : {}),
    ...(t.rentChanges
      ? {
          rentChanges: [...t.rentChanges]
            .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())
            .map((r) => ({
              id: r.id,
              effectiveFrom: toDateOnly(r.effectiveFrom),
              rentAmountCents: r.rentAmountCents,
              note: r.note,
            })),
        }
      : {}),
  };
}

export function serializeFile(f: File) {
  return {
    id: f.id,
    purpose: f.purpose,
    filename: f.storageKey.split("/").pop() ?? f.storageKey,
    contentType: f.contentType,
    sizeBytes: Number(f.sizeBytes),
    checksumSha256: f.checksumSha256,
    status: f.status,
    createdAt: f.createdAt.toISOString(),
  };
}

export function serializeContract(
  c: Contract & { file?: File; tenancy?: Tenancy & { tenant?: Tenant } }
) {
  return {
    id: c.id,
    tenancyId: c.tenancyId,
    kind: c.kind,
    source: c.source,
    fileId: c.fileId,
    generatedDocumentId: c.generatedDocumentId,
    signedOn: c.signedOn ? toDateOnly(c.signedOn) : null,
    status: c.status,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    ...(c.file ? { file: serializeFile(c.file) } : {}),
    ...(c.tenancy
      ? {
          tenancy: {
            id: c.tenancy.id,
            startDate: toDateOnly(c.tenancy.startDate),
            endDate: c.tenancy.endDate ? toDateOnly(c.tenancy.endDate) : null,
            status: c.tenancy.status,
            ...(c.tenancy.tenant
              ? { tenant: { id: c.tenancy.tenant.id, fullName: c.tenancy.tenant.fullName } }
              : {}),
          },
        }
      : {}),
  };
}

export function serializeTransaction(
  t: Transaction & {
    property?: Property;
    tenancy?: (Tenancy & { tenant?: Tenant }) | null;
    receiptFile?: File | null;
  }
) {
  return {
    id: t.id,
    propertyId: t.propertyId,
    tenancyId: t.tenancyId,
    direction: t.direction,
    category: t.category,
    amountCents: t.amountCents,
    currency: CURRENCY,
    occurredOn: toDateOnly(t.occurredOn),
    description: t.description,
    receiptFileId: t.receiptFileId,
    rentPeriod: t.rentPeriod ? toDateOnly(t.rentPeriod) : null,
    paymentMethod: t.paymentMethod,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(t.property ? { property: { id: t.property.id, nickname: t.property.nickname } } : {}),
    ...(t.tenancy
      ? {
          tenancy: {
            id: t.tenancy.id,
            ...(t.tenancy.tenant
              ? { tenant: { id: t.tenancy.tenant.id, fullName: t.tenancy.tenant.fullName } }
              : {}),
          },
        }
      : {}),
    ...(t.receiptFile ? { receiptFile: serializeFile(t.receiptFile) } : {}),
  };
}

export function serializeComplianceItem(
  c: ComplianceItem & { property?: Property; documentFile?: File | null }
) {
  return {
    id: c.id,
    propertyId: c.propertyId,
    kind: c.kind,
    label: c.label,
    dueOn: toDateOnly(c.dueOn),
    completedOn: c.completedOn ? toDateOnly(c.completedOn) : null,
    documentFileId: c.documentFileId,
    recurrenceMonths: c.recurrenceMonths,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    ...(c.property ? { property: { id: c.property.id, nickname: c.property.nickname } } : {}),
    ...(c.documentFile ? { documentFile: serializeFile(c.documentFile) } : {}),
  };
}

export function serializeReminder(r: Reminder) {
  return {
    id: r.id,
    subjectType: r.subjectType,
    subjectId: r.subjectId,
    dueOn: toDateOnly(r.dueOn),
    leadDays: r.leadDays,
    lastNotifiedLead: r.lastNotifiedLead,
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function serializeNotification(n: Notification) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    linkPath: n.linkPath,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

export function serializeJob(j: Job) {
  return {
    id: j.id,
    type: j.type,
    status: j.status,
    runAt: j.runAt.toISOString(),
    attempts: j.attempts,
    maxAttempts: j.maxAttempts,
    lastError: j.lastError,
    createdAt: j.createdAt.toISOString(),
    updatedAt: j.updatedAt.toISOString(),
  };
}

export function serializeSettings(s: UserSettings) {
  return {
    defaultLeadDays: s.defaultLeadDays,
    rentOverdueGraceDays: s.rentOverdueGraceDays,
    emailEnabled: s.emailEnabled,
    clausePetsDefault: s.clausePetsDefault,
    clauseGardenDefault: s.clauseGardenDefault,
    updatedAt: s.updatedAt.toISOString(),
  };
}
