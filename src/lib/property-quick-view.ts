import { prisma } from "@/lib/db";
import { diffDays, firstOfMonth, parseDateOnly, toDateOnly } from "@/lib/dates";
import { deriveRentPeriods, monthStatus, type MonthStatus } from "@/lib/income";
import { ownershipInclude } from "@/lib/property-ownership";
import { serializeProperty } from "@/lib/serializers";

/**
 * One-glance status per property for the Simple view and the agent read API:
 * this month's rent position, the next compliance deadline and a short list
 * of things that need attention. Computed on read, like the overview stats.
 */

export type QuickRentStatus = MonthStatus | "vacant";

export interface QuickViewTenancy {
  id: string;
  tenantName: string;
  rentAmountCents: number;
  rentDueDay: number;
  thisMonth: {
    period: string;
    dueDate: string;
    expectedCents: number;
    receivedCents: number;
    status: MonthStatus;
  } | null;
}

export interface QuickViewCompliance {
  id: string;
  kind: string;
  label: string;
  dueOn: string;
  daysUntil: number;
  recurrenceMonths: number | null;
}

export interface PropertyQuickView {
  id: string;
  nickname: string;
  address: string;
  propertyType: string;
  bedrooms: number | null;
  status: string;
  currentMonthlyIncomeCents: number | null;
  potentialMonthlyIncomeCents: number | null;
  notes: string | null;
  mainLandlordName: string | null;
  tenancies: QuickViewTenancy[];
  rent: {
    period: string;
    expectedCents: number;
    receivedCents: number;
    status: QuickRentStatus;
  };
  nextCompliance: QuickViewCompliance | null;
  openCompliance: QuickViewCompliance[];
  overdueComplianceCount: number;
  attention: string[];
}

/** Worst-first: the property shows the most urgent tenancy's status. */
const RENT_SEVERITY: MonthStatus[] = ["overdue", "partial", "due", "upcoming", "paid"];

export function rollUpRentStatus(statuses: MonthStatus[]): QuickRentStatus {
  if (statuses.length === 0) return "vacant";
  for (const s of RENT_SEVERITY) if (statuses.includes(s)) return s;
  return "paid";
}

export async function buildPropertyQuickView(opts: {
  today: string;
  graceDays: number;
  status?: "active" | "archived";
  propertyIds?: string[];
}): Promise<PropertyQuickView[]> {
  const { today, graceDays } = opts;
  const period = firstOfMonth(parseDateOnly(today));
  const periodKey = toDateOnly(period);

  const properties = await prisma.property.findMany({
    where: {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.propertyIds ? { id: { in: opts.propertyIds } } : {}),
    },
    include: ownershipInclude,
    orderBy: { nickname: "asc" },
  });
  if (properties.length === 0) return [];
  const ids = properties.map((p) => p.id);

  const [tenancies, compliance] = await Promise.all([
    prisma.tenancy.findMany({
      where: { propertyId: { in: ids }, status: "active" },
      include: { tenant: true, rentChanges: true },
      orderBy: { startDate: "asc" },
    }),
    prisma.complianceItem.findMany({
      where: { propertyId: { in: ids }, completedOn: null },
      orderBy: { dueOn: "asc" },
    }),
  ]);
  const received = tenancies.length
    ? await prisma.transaction.groupBy({
        by: ["tenancyId"],
        _sum: { amountCents: true },
        where: {
          direction: "income",
          category: "rent",
          rentPeriod: period,
          tenancyId: { in: tenancies.map((t) => t.id) },
        },
      })
    : [];
  const receivedByTenancy = new Map(
    received.map((r) => [r.tenancyId, r._sum.amountCents ?? 0])
  );

  return properties.map((raw) => {
    const property = serializeProperty(raw);
    const propertyTenancies: QuickViewTenancy[] = tenancies
      .filter((t) => t.propertyId === raw.id)
      .map((t) => {
        const p = deriveRentPeriods(t, period.getUTCFullYear()).find(
          (x) => x.period === periodKey
        );
        const receivedCents = receivedByTenancy.get(t.id) ?? 0;
        return {
          id: t.id,
          tenantName: t.tenant.fullName,
          rentAmountCents: t.rentAmountCents,
          rentDueDay: t.rentDueDay,
          thisMonth: p
            ? {
                ...p,
                receivedCents,
                status: monthStatus({
                  receivedCents,
                  expectedCents: p.expectedCents,
                  dueDate: p.dueDate,
                  today,
                  graceDays,
                }),
              }
            : null,
        };
      });

    const withPeriod = propertyTenancies.flatMap((t) => (t.thisMonth ? [t.thisMonth] : []));
    const rent = {
      period: periodKey,
      expectedCents: withPeriod.reduce((s, x) => s + x.expectedCents, 0),
      receivedCents: withPeriod.reduce((s, x) => s + x.receivedCents, 0),
      status:
        propertyTenancies.length === 0
          ? ("vacant" as const)
          : rollUpRentStatus(withPeriod.map((x) => x.status)),
    };

    const openCompliance: QuickViewCompliance[] = compliance
      .filter((c) => c.propertyId === raw.id)
      .map((c) => ({
        id: c.id,
        kind: c.kind,
        label: c.label,
        dueOn: toDateOnly(c.dueOn),
        daysUntil: diffDays(parseDateOnly(today), c.dueOn),
        recurrenceMonths: c.recurrenceMonths,
      }));
    const overdueComplianceCount = openCompliance.filter((c) => c.daysUntil < 0).length;

    const attention: string[] = [];
    if (rent.status === "overdue" || rent.status === "partial") {
      attention.push(rent.status === "overdue" ? "Rent overdue" : "Rent part-paid");
    }
    if (overdueComplianceCount > 0) {
      attention.push(
        `${overdueComplianceCount} compliance item${overdueComplianceCount === 1 ? "" : "s"} overdue`
      );
    } else if (openCompliance[0] && openCompliance[0].daysUntil <= 30) {
      attention.push(`${openCompliance[0].label} due in ${openCompliance[0].daysUntil}d`);
    }
    if (property.ownershipStatus === "pending") attention.push("Ownership shares pending");

    return {
      id: property.id,
      nickname: property.nickname,
      address: [property.addressLine1, property.addressLine2, property.city, property.postcode]
        .filter(Boolean)
        .join(", "),
      propertyType: property.propertyType,
      bedrooms: property.bedrooms,
      status: property.status,
      currentMonthlyIncomeCents: property.currentMonthlyIncomeCents,
      potentialMonthlyIncomeCents: property.potentialMonthlyIncomeCents,
      notes: property.notes,
      mainLandlordName: property.mainLandlord?.fullName ?? null,
      tenancies: propertyTenancies,
      rent,
      nextCompliance: openCompliance[0] ?? null,
      openCompliance,
      overdueComplianceCount,
      attention,
    };
  });
}
