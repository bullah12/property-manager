import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/respond";
import { parse, parseBody } from "@/lib/api/validate";
import { requireAdmin } from "@/lib/auth";
import { todayInTimezone, toDateOnly } from "@/lib/dates";
import { dateOnly } from "@/lib/schemas/tenancy";
import { serializeTenancy } from "@/lib/serializers";
import { changeTenancyRent } from "@/lib/tenancies";

const paramsSchema = z.object({ id: z.uuid() });
const bodySchema = z.strictObject({
  rentAmountCents: z.number().int().positive(),
  effectiveFrom: dateOnly,
  note: z.string().trim().max(500).nullish(),
});

/** Record a rent change from a date; earlier months keep the old rent. */
export const POST = apiHandler<{ id: string }>(async (req, { params }) => {
  const { user } = await requireAdmin();
  const { id } = parse(paramsSchema, params);
  const body = await parseBody(req, bodySchema);
  const tenancy = await changeTenancyRent({
    tenancyId: id,
    effectiveFrom: body.effectiveFrom,
    rentAmountCents: body.rentAmountCents,
    note: body.note,
    userId: user.id,
    today: toDateOnly(todayInTimezone(user.timezone)),
  });
  return ok(serializeTenancy(tenancy), 201);
});
