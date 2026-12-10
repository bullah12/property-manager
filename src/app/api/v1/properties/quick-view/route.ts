import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { ok } from "@/lib/api/respond";
import { parseQuery } from "@/lib/api/validate";
import { requireAdmin } from "@/lib/auth";
import { todayInTimezone, toDateOnly } from "@/lib/dates";
import { buildPropertyQuickView } from "@/lib/property-quick-view";

const query = z.object({
  status: z.enum(["active", "archived", "all"]).default("active"),
});

/** Simple-view board: every property with rent + compliance status. */
export const GET = apiHandler(async (req) => {
  const { user, settings } = await requireAdmin();
  const q = parseQuery(req, query);
  const today = toDateOnly(todayInTimezone(user.timezone));
  const items = await buildPropertyQuickView({
    today,
    graceDays: settings.rentOverdueGraceDays,
    status: q.status === "all" ? undefined : q.status,
  });
  return ok({ today, items });
});
