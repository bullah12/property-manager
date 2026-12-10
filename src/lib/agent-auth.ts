import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { AgentAccessToken, Workspace } from "@prisma/client";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ApiError, forbidden, unauthenticated } from "@/lib/api/errors";
import { errorResponse } from "@/lib/api/respond";
import { prisma, runInWorkspace } from "@/lib/db";

/**
 * Bearer-token access for external LLM agents (Claude Code, ChatGPT, etc).
 *
 * Tokens are created by a workspace admin in Settings, are scoped to one
 * workspace, expire, and can be revoked at any time. Scopes:
 *   - read:    view portfolio data
 *   - propose: submit change proposals for the admin to review
 * There is no scope that lets an agent apply a change.
 */

export const AGENT_SCOPES = ["read", "propose"] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];
export const AGENT_TOKEN_PREFIX = "pmk_";
export const AGENT_TOKEN_MAX_DAYS = 90;

export function hashAgentToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateAgentToken() {
  const token = `${AGENT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashAgentToken(token), prefix: token.slice(0, 12) };
}

export function parseBearer(header: string | null): string | null {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

export type TokenState = "active" | "expired" | "revoked";

export function tokenState(
  t: Pick<AgentAccessToken, "revokedAt" | "expiresAt">,
  now = new Date()
): TokenState {
  if (t.revokedAt) return "revoked";
  if (t.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

export interface AgentContext {
  token: AgentAccessToken;
  workspace: Workspace;
  timezone: string;
  graceDays: number;
}

const ADMIN_ROLES = new Set(["owner", "admin"]);

export async function authenticateAgent(
  req: NextRequest,
  scope: AgentScope | "any"
): Promise<AgentContext> {
  const raw = parseBearer(req.headers.get("authorization"));
  if (!raw || !raw.startsWith(AGENT_TOKEN_PREFIX)) {
    throw unauthenticated("Send an agent token as 'Authorization: Bearer pmk_…'");
  }
  // Lookup runs outside any workspace context: the token decides the workspace.
  const token = await prisma.agentAccessToken.findUnique({
    where: { tokenHash: hashAgentToken(raw) },
    include: { workspace: true, createdBy: { include: { settings: true } } },
  });
  if (!token || tokenState(token) !== "active") {
    throw unauthenticated("Agent token is invalid, expired or revoked");
  }
  if (token.workspace.status !== "active") throw forbidden("Workspace is not active");

  // The grant lives only as long as its grantor's admin access.
  const grantor = token.createdBy;
  const membership = grantor
    ? await prisma.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId: token.workspaceId, userId: grantor.id } },
      })
    : null;
  if (
    !grantor ||
    grantor.status !== "active" ||
    !membership ||
    membership.status !== "active" ||
    !ADMIN_ROLES.has(membership.role)
  ) {
    throw forbidden("The person who granted this token no longer has admin access");
  }
  if (scope !== "any" && !token.scopes.includes(scope)) {
    throw forbidden(`This token does not have the '${scope}' permission`);
  }

  await prisma.agentAccessToken.update({
    where: { id: token.id },
    data: { lastUsedAt: new Date() },
  });

  const { workspace, createdBy, ...bare } = token;
  return {
    token: bare,
    workspace,
    timezone: createdBy?.timezone ?? "Europe/London",
    graceDays: createdBy?.settings?.rentOverdueGraceDays ?? 3,
  };
}

interface AgentHandlerCtx<P> {
  params: P;
  requestId: string;
  agent: AgentContext;
}

/**
 * Route wrapper for /api/agent/v1/*: same envelope and error mapping as
 * apiHandler, but authenticated by agent token and pinned to its workspace.
 */
export function agentHandler<P = Record<string, never>>(
  scope: AgentScope | "any",
  fn: (req: NextRequest, ctx: AgentHandlerCtx<P>) => Promise<NextResponse>
) {
  return async (req: NextRequest, ctx: { params: Promise<P> }): Promise<NextResponse> => {
    const requestId = randomUUID();
    let res: NextResponse;
    try {
      const params = ctx.params ? await ctx.params : ({} as P);
      const agent = await authenticateAgent(req, scope);
      res = await runInWorkspace(agent.workspace.id, () => fn(req, { params, requestId, agent }));
    } catch (err) {
      if (err instanceof ApiError) {
        res = errorResponse(err.code, err.message, err.details);
      } else {
        console.error(`[${requestId}] Unhandled agent API error:`, err);
        res = errorResponse("INTERNAL", "Internal server error");
      }
    }
    res.headers.set("X-Request-Id", requestId);
    res.headers.set("Cache-Control", "private, no-store, max-age=0");
    return res;
  };
}
