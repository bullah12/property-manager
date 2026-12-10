import { z } from "zod";
import { ok } from "@/lib/api/respond";
import { parseQuery } from "@/lib/api/validate";
import { agentHandler } from "@/lib/agent-auth";
import { todayInTimezone, toDateOnly } from "@/lib/dates";
import { buildPropertyQuickView } from "@/lib/property-quick-view";

const query = z.object({
  status: z.enum(["active", "archived", "all"]).default("active"),
});

export const GET = agentHandler("read", async (req, { agent }) => {
  const q = parseQuery(req, query);
  const today = toDateOnly(todayInTimezone(agent.timezone));
  const items = await buildPropertyQuickView({
    today,
    graceDays: agent.graceDays,
    status: q.status === "all" ? undefined : q.status,
  });
  return ok({ today, items });
});
