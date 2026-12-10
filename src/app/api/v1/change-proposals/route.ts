import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { listMeta, okList } from "@/lib/api/respond";
import { paginationQuery, parseQuery } from "@/lib/api/validate";
import { requireAdmin } from "@/lib/auth";
import { serializeProposal } from "@/lib/change-proposals";
import { prisma } from "@/lib/db";

const listQuery = paginationQuery.extend({
  status: z.enum(["pending", "decided", "all"]).default("pending"),
});

export const GET = apiHandler(async (req) => {
  await requireAdmin();
  const q = parseQuery(req, listQuery);
  const now = new Date();
  // "pending" means still approvable; expired-but-pending rows count as decided.
  const where: Prisma.ChangeProposalWhereInput =
    q.status === "pending"
      ? { status: "pending", expiresAt: { gt: now } }
      : q.status === "decided"
        ? { OR: [{ status: { not: "pending" } }, { expiresAt: { lte: now } }] }
        : {};
  const [total, rows] = await prisma.$transaction([
    prisma.changeProposal.count({ where }),
    prisma.changeProposal.findMany({
      where,
      include: { decidedBy: true },
      orderBy: { createdAt: "desc" },
      skip: (q.page - 1) * q.perPage,
      take: q.perPage,
    }),
  ]);
  return okList(rows.map(serializeProposal), listMeta(q.page, q.perPage, total));
});
