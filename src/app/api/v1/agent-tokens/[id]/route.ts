import { z } from "zod";
import { notFound } from "@/lib/api/errors";
import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/respond";
import { parse } from "@/lib/api/validate";
import { serializeAgentToken } from "@/lib/agent-tokens";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";

const paramsSchema = z.object({ id: z.uuid() });

/** Revoke immediately. Pending proposals from the token stay reviewable. */
export const DELETE = apiHandler<{ id: string }>(async (_req, { params }) => {
  await requireAdmin();
  const { id } = parse(paramsSchema, params);
  const existing = await prisma.agentAccessToken.findUnique({ where: { id } });
  if (!existing) throw notFound("Agent token");
  const row = await prisma.agentAccessToken.update({
    where: { id },
    data: { revokedAt: existing.revokedAt ?? new Date() },
    include: { createdBy: true },
  });
  return ok(serializeAgentToken(row));
});
