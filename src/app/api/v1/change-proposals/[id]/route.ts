import { z } from "zod";
import { notFound } from "@/lib/api/errors";
import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/respond";
import { parse } from "@/lib/api/validate";
import { requireAdmin } from "@/lib/auth";
import { serializeProposal } from "@/lib/change-proposals";
import { prisma } from "@/lib/db";

const paramsSchema = z.object({ id: z.uuid() });

export const GET = apiHandler<{ id: string }>(async (_req, { params }) => {
  await requireAdmin();
  const { id } = parse(paramsSchema, params);
  const row = await prisma.changeProposal.findUnique({
    where: { id },
    include: { decidedBy: true },
  });
  if (!row) throw notFound("Change proposal");
  return ok(serializeProposal(row));
});
