import type { AgentAccessToken, User } from "@prisma/client";
import { tokenState } from "@/lib/agent-auth";

export function serializeAgentToken(t: AgentAccessToken & { createdBy?: User | null }) {
  return {
    id: t.id,
    name: t.name,
    tokenPrefix: t.tokenPrefix,
    scopes: t.scopes,
    state: tokenState(t),
    expiresAt: t.expiresAt.toISOString(),
    revokedAt: t.revokedAt?.toISOString() ?? null,
    lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    createdBy: t.createdBy ? { id: t.createdBy.id, displayName: t.createdBy.displayName } : null,
  };
}

export type AgentTokenDto = ReturnType<typeof serializeAgentToken>;
