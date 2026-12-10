"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DateDisplay } from "@/components/date-display";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AgentTokenDto } from "@/lib/agent-tokens";
import { api, ApiClientError } from "@/lib/api-client";

type Scope = "read" | "propose";

const SCOPE_LABELS: Record<Scope, { label: string; help: string }> = {
  read: { label: "Read my portfolio", help: "Properties, tenancies, rent status and deadlines" },
  propose: {
    label: "Suggest changes",
    help: "Submit changes that wait for your approval on the AI changes page",
  },
};

const STATE_STYLES: Record<string, string> = {
  active: "bg-emerald-100 text-emerald-800 border-emerald-200",
  expired: "bg-muted text-muted-foreground",
  revoked: "bg-muted text-muted-foreground",
};

function agentInstructions(origin: string, token: string) {
  return `You can help manage my property portfolio through its API.

Base URL: ${origin}/api/agent/v1
Auth header: Authorization: Bearer ${token}

Start with GET /context. It lists the rules and the exact shape of every allowed change.
Then read data with GET /properties (and GET /properties/{id} for detail).

You cannot change anything directly. To make changes, POST /proposals with a title,
a rationale and a list of operations. I will review a before/after preview in the app
and approve or reject it. Money is in pence; dates are YYYY-MM-DD.
Tell me what you proposed and check GET /proposals/{id} for the outcome.`;
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error("Copy failed. Select the text and copy it manually.");
  }
}

function showError(err: unknown) {
  toast.error(err instanceof ApiClientError ? err.message : "Request failed");
}

export function AiAccessCard() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(["read", "propose"]);
  const [days, setDays] = useState("7");
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);

  const tokens = useQuery({
    queryKey: ["agent-tokens"],
    queryFn: async () => (await api.get<AgentTokenDto[]>("/api/v1/agent-tokens")).data,
  });

  const create = useMutation({
    mutationFn: async () =>
      (
        await api.post<AgentTokenDto & { token: string }>("/api/v1/agent-tokens", {
          name: name.trim(),
          scopes,
          expiresInDays: Number(days),
        })
      ).data,
    onSuccess: (data) => {
      setCreated({ token: data.token, name: data.name });
      setName("");
      void queryClient.invalidateQueries({ queryKey: ["agent-tokens"] });
    },
    onError: showError,
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/api/v1/agent-tokens/${id}`),
    onSuccess: () => {
      toast.success("Access revoked");
      void queryClient.invalidateQueries({ queryKey: ["agent-tokens"] });
    },
    onError: showError,
  });

  const toggleScope = (s: Scope, on: boolean) =>
    setScopes((prev) => (on ? [...new Set([...prev, s])] : prev.filter((x) => x !== s)));

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  return (
    <Card className="max-w-2xl" id="ai-access">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="size-4" /> AI access
        </CardTitle>
        <CardDescription>
          Let an AI assistant (e.g. Claude or ChatGPT) read this portfolio and suggest changes.
          Assistants can never apply changes themselves: every suggestion waits for your approval
          on the AI changes page. Access expires automatically and can be revoked at any time.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {created ? (
          <div className="space-y-3 rounded-lg border border-emerald-300 bg-emerald-50/60 p-4">
            <p className="text-sm font-medium">
              Access for “{created.name}” created. Copy the key now; it won&apos;t be shown again.
            </p>
            <div className="flex gap-2">
              <Input readOnly value={created.token} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
              <Button variant="outline" size="icon" aria-label="Copy key" onClick={() => copy(created.token, "Key")}>
                <Copy className="size-4" />
              </Button>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">
                Or paste these instructions into your assistant:
              </p>
              <pre className="max-h-48 overflow-auto rounded border bg-background p-2 text-xs whitespace-pre-wrap">
                {agentInstructions(origin, created.token)}
              </pre>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => copy(agentInstructions(origin, created.token), "Instructions")}>
                  <Copy className="size-4" /> Copy instructions
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setCreated(null)}>
                  Done
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && scopes.length) create.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <div className="space-y-1.5">
              <Label htmlFor="ai-name">Assistant name</Label>
              <Input
                id="ai-name"
                placeholder="e.g. Claude, rent reconciliation"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Expires after</Label>
              <Select value={days} onValueChange={setDays}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 day</SelectItem>
                  <SelectItem value="7">7 days</SelectItem>
                  <SelectItem value="30">30 days</SelectItem>
                  <SelectItem value="90">90 days</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Permissions</legend>
            {(Object.keys(SCOPE_LABELS) as Scope[]).map((s) => (
              <label key={s} className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={scopes.includes(s)}
                  onCheckedChange={(v) => toggleScope(s, v === true)}
                  className="mt-0.5"
                />
                <span>
                  {SCOPE_LABELS[s].label}
                  <span className="block text-xs text-muted-foreground">{SCOPE_LABELS[s].help}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <Button type="submit" disabled={!name.trim() || scopes.length === 0 || create.isPending}>
            {create.isPending ? "Creating…" : "Grant access"}
          </Button>
        </form>

        <div className="space-y-2">
          <h4 className="text-sm font-medium">Access keys</h4>
          {tokens.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : !tokens.data?.length ? (
            <p className="text-sm text-muted-foreground">No assistant has access.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {tokens.data.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{t.name}</span>
                      <code className="text-xs text-muted-foreground">{t.tokenPrefix}…</code>
                      <Badge variant="outline" className={`capitalize ${STATE_STYLES[t.state]}`}>
                        {t.state}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t.scopes.map((s) => SCOPE_LABELS[s as Scope]?.label ?? s).join(" + ")} ·{" "}
                      {t.state === "revoked" ? (
                        <>revoked <DateDisplay iso={t.revokedAt} /></>
                      ) : (
                        <>{t.state === "expired" ? "expired" : "expires"} <DateDisplay iso={t.expiresAt} /></>
                      )}
                      {" · "}
                      {t.lastUsedAt ? <>last used <DateDisplay iso={t.lastUsedAt} withTime /></> : "never used"}
                    </p>
                  </div>
                  {t.state === "active" ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="outline" size="sm">
                          Revoke
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Revoke “{t.name}”?</AlertDialogTitle>
                          <AlertDialogDescription>
                            The assistant loses access immediately. Suggestions it already made
                            stay on the AI changes page for you to review.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={() => revoke.mutate(t.id)}>Revoke</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
