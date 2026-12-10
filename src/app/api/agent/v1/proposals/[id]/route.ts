import { z } from "zod";
import { notFound } from "@/lib/api/errors";
import { ok } from "@/lib/api/respond";
import { parse } from "@/lib/api/validate";
import { agentHandler } from "@/lib/agent-auth";
import { serializeProposal } from "@/lib/change-proposals";
import { prisma } from "@/lib/db";

const paramsSchema = z.object({ id: z.uuid() });

/** Agents can only see proposals submitted with their own token. */
export const GET = agentHandler<{ id: string }>("propose", async (_req, { params, agent }) => {
  const { id } = parse(paramsSchema, params);
  const row = await prisma.changeProposal.findFirst({
    where: { id, tokenId: agent.token.id },
  });
  if (!row) throw notFound("Change proposal");
  return ok(serializeProposal(row));
});
