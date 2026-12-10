import { ok } from "@/lib/api/respond";
import { parseBody } from "@/lib/api/validate";
import { agentHandler } from "@/lib/agent-auth";
import { createProposal, proposalInputSchema, serializeProposal } from "@/lib/change-proposals";
import { prisma } from "@/lib/db";
import { todayInTimezone, toDateOnly } from "@/lib/dates";

/** Submit changes for review. Nothing is applied until the owner approves. */
export const POST = agentHandler("propose", async (req, { agent }) => {
  const input = await parseBody(req, proposalInputSchema);
  const row = await createProposal({
    input,
    tokenId: agent.token.id,
    sourceLabel: agent.token.name,
    today: toDateOnly(todayInTimezone(agent.timezone)),
  });
  return ok(
    {
      ...serializeProposal(row),
      message:
        "Proposal submitted. Nothing has changed yet: the owner must review and approve it in the app (AI changes page).",
    },
    201
  );
});

export const GET = agentHandler("propose", async (_req, { agent }) => {
  const rows = await prisma.changeProposal.findMany({
    where: { tokenId: agent.token.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return ok(rows.map(serializeProposal));
});
