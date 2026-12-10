import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/respond";
import { parseBody } from "@/lib/api/validate";
import {
  AGENT_SCOPES,
  AGENT_TOKEN_MAX_DAYS,
  generateAgentToken,
} from "@/lib/agent-auth";
import { serializeAgentToken } from "@/lib/agent-tokens";
import { requireAdmin } from "@/lib/auth";
import { prisma, requireWorkspaceId } from "@/lib/db";

export const GET = apiHandler(async () => {
  await requireAdmin();
  const rows = await prisma.agentAccessToken.findMany({
    orderBy: { createdAt: "desc" },
    include: { createdBy: true },
    take: 100,
  });
  return ok(rows.map(serializeAgentToken));
});

const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  scopes: z
    .array(z.enum(AGENT_SCOPES))
    .min(1)
    .refine((a) => new Set(a).size === a.length, "scopes must be unique"),
  expiresInDays: z.number().int().min(1).max(AGENT_TOKEN_MAX_DAYS),
});

/** Grant access: the plaintext token is returned once and never stored. */
export const POST = apiHandler(async (req) => {
  const { user } = await requireAdmin();
  const body = await parseBody(req, createSchema);
  const { token, hash, prefix } = generateAgentToken();
  const row = await prisma.agentAccessToken.create({
    data: {
      workspaceId: requireWorkspaceId(),
      createdByUserId: user.id,
      name: body.name,
      scopes: body.scopes,
      tokenHash: hash,
      tokenPrefix: prefix,
      expiresAt: new Date(Date.now() + body.expiresInDays * 86_400_000),
    },
    include: { createdBy: true },
  });
  return ok({ ...serializeAgentToken(row), token }, 201);
});
