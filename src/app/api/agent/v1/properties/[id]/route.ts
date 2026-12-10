import { z } from "zod";
import { notFound } from "@/lib/api/errors";
import { ok } from "@/lib/api/respond";
import { parse } from "@/lib/api/validate";
import { agentHandler } from "@/lib/agent-auth";
import { prisma } from "@/lib/db";
import { todayInTimezone, toDateOnly } from "@/lib/dates";
import { buildPropertyQuickView } from "@/lib/property-quick-view";
import { serializeTransaction } from "@/lib/serializers";

const paramsSchema = z.object({ id: z.uuid() });

export const GET = agentHandler<{ id: string }>("read", async (_req, { params, agent }) => {
  const { id } = parse(paramsSchema, params);
  const today = toDateOnly(todayInTimezone(agent.timezone));
  const [summary] = await buildPropertyQuickView({
    today,
    graceDays: agent.graceDays,
    propertyIds: [id],
  });
  if (!summary) throw notFound("Property");
  const transactions = await prisma.transaction.findMany({
    where: { propertyId: id },
    orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }],
    take: 25,
    include: { tenancy: { include: { tenant: true } } },
  });
  return ok({
    today,
    property: summary,
    recentTransactions: transactions.map((t) => {
      const s = serializeTransaction(t);
      return {
        id: s.id,
        direction: s.direction,
        category: s.category,
        amountCents: s.amountCents,
        occurredOn: s.occurredOn,
        rentPeriod: s.rentPeriod,
        paymentMethod: s.paymentMethod,
        hasReceipt: s.receiptFileId !== null,
        description: s.description,
        tenancyId: s.tenancyId,
      };
    }),
  });
});
