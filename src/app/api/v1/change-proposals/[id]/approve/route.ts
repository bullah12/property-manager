import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/respond";
import { parse } from "@/lib/api/validate";
import { requireAdmin } from "@/lib/auth";
import { approveProposal, serializeProposal } from "@/lib/change-proposals";

const paramsSchema = z.object({ id: z.uuid() });
const bodySchema = z.object({ note: z.string().trim().max(1000).optional() });

/** Session-only: agent tokens can never reach this route. */
export const POST = apiHandler<{ id: string }>(async (req, { params }) => {
  const { user } = await requireAdmin();
  const { id } = parse(paramsSchema, params);
  const body = parse(bodySchema, await req.json().catch(() => ({})));
  const row = await approveProposal(id, user.id, body.note);
  return ok(serializeProposal(row));
});
