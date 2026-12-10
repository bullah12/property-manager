"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Bot, Check, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { DateDisplay } from "@/components/date-display";
import { formatMoney } from "@/components/money";
import { PanelLoading } from "@/components/panel-loading";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useChangeProposals, type ChangeProposalDto } from "@/hooks/use-change-proposals";
import { api, ApiClientError } from "@/lib/api-client";
import type { FieldChange, PreparedOperation } from "@/lib/change-proposals-core";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800 border-amber-200",
  applied: "bg-emerald-100 text-emerald-800 border-emerald-200",
  rejected: "bg-muted text-muted-foreground",
  failed: "bg-red-100 text-red-800 border-red-200",
  expired: "bg-muted text-muted-foreground",
};

const OP_LABELS: Record<string, string> = {
  "property.update": "Edit property",
  "transaction.create": "New transaction",
  "compliance.create": "New compliance item",
  "compliance.complete": "Complete compliance item",
  "compliance.reschedule": "Reschedule compliance item",
};

function FormattedValue({ change, value }: { change: FieldChange; value: FieldChange["before"] }) {
  if (value === null || value === "") return <span className="text-muted-foreground">—</span>;
  if (change.format === "money" && typeof value === "number") return <>{formatMoney(value)}</>;
  if (change.format === "date" && typeof value === "string") return <DateDisplay iso={value} />;
  return <span className="whitespace-pre-wrap break-words">{String(value).replaceAll("_", " ")}</span>;
}

export function AiChangesScreen() {
  const [tab, setTab] = useState<"pending" | "decided">("pending");
  const pending = useChangeProposals("pending");
  const decided = useChangeProposals("decided");

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4 text-sm">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" />
        <div className="space-y-1">
          <p className="font-medium">AI assistants can only suggest changes.</p>
          <p className="text-muted-foreground">
            Nothing here has been applied. Review each change and approve or reject it. If the
            data changes after a suggestion was made, approval is blocked so you never apply
            something you didn&apos;t see. Manage which assistants have access in{" "}
            <Link href="/settings#ai-access" className="underline">
              Settings → AI access
            </Link>
            .
          </p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="pending">
            Awaiting review{pending.data?.length ? ` (${pending.data.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="decided">History</TabsTrigger>
        </TabsList>
        <TabsContent value="pending" className="space-y-3">
          <ProposalList query={pending} empty="No changes waiting for review." />
        </TabsContent>
        <TabsContent value="decided" className="space-y-3">
          <ProposalList query={decided} empty="No decisions yet." />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ProposalList({
  query,
  empty,
}: {
  query: ReturnType<typeof useChangeProposals>;
  empty: string;
}) {
  if (query.isLoading) return <PanelLoading label="Loading…" />;
  if (query.isError || !query.data) {
    return (
      <div className="rounded-lg border p-4 text-sm text-muted-foreground">
        Could not load proposals.{" "}
        <button className="underline" onClick={() => query.refetch()}>
          Retry
        </button>
      </div>
    );
  }
  if (query.data.length === 0) {
    return (
      <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
        <Bot className="mx-auto mb-2 size-6" />
        {empty}
      </div>
    );
  }
  return (
    <>
      {query.data.map((p) => (
        <ProposalCard key={p.id} proposal={p} />
      ))}
    </>
  );
}

function ProposalCard({ proposal: p }: { proposal: ChangeProposalDto }) {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<null | "approve" | "reject">(null);
  const [note, setNote] = useState("");
  const warningCount = p.operations.reduce((n, op) => n + op.warnings.length, 0);
  const targets = new Set(p.operations.map((op) => op.targetLabel.split(" · ").pop()));

  const decide = useMutation({
    mutationFn: (action: "approve" | "reject") =>
      api.post<ChangeProposalDto>(`/api/v1/change-proposals/${p.id}/${action}`, {
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: (_res, action) => {
      toast.success(action === "approve" ? "Changes applied" : "Proposal rejected");
      setConfirm(null);
      // Approval can touch any property data.
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : "Action failed");
      setConfirm(null);
      void queryClient.invalidateQueries({ queryKey: ["change-proposals"] });
    },
  });

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{p.title}</h3>
            <Badge variant="outline" className={cn("capitalize", STATUS_STYLES[p.status])}>
              {p.status}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            From <span className="font-medium">{p.sourceLabel}</span> ·{" "}
            <DateDisplay iso={p.createdAt} withTime /> · {p.operations.length} change
            {p.operations.length === 1 ? "" : "s"}
            {p.status === "pending" ? (
              <>
                {" "}
                · expires <DateDisplay iso={p.expiresAt} />
              </>
            ) : null}
          </p>
          {p.rationale ? <p className="text-sm whitespace-pre-wrap">{p.rationale}</p> : null}
        </div>
        {p.status === "pending" ? (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirm("reject")}>
              <X className="size-4" /> Reject
            </Button>
            <Button size="sm" onClick={() => setConfirm("approve")}>
              <Check className="size-4" /> Approve & apply
            </Button>
          </div>
        ) : null}
      </div>

      <div className="divide-y">
        {p.operations.map((op, i) => (
          <OperationView key={i} op={op} index={i} />
        ))}
      </div>

      {p.status !== "pending" ? (
        <div className="border-t px-4 py-3 text-xs text-muted-foreground">
          {p.decidedBy ? (
            <>
              {p.status === "failed" ? "Approval attempted" : `${p.status[0].toUpperCase()}${p.status.slice(1)}`}{" "}
              by {p.decidedBy.displayName}
              {p.decidedAt ? (
                <>
                  {" "}
                  · <DateDisplay iso={p.decidedAt} withTime />
                </>
              ) : null}
            </>
          ) : p.status === "expired" ? (
            "Expired without review"
          ) : null}
          {p.decisionNote ? <> · “{p.decisionNote}”</> : null}
          {p.error ? <p className="mt-1 text-red-700">{p.error}</p> : null}
        </div>
      ) : null}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === "approve"
                ? `Apply ${p.operations.length} change${p.operations.length === 1 ? "" : "s"}?`
                : "Reject this proposal?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "approve" ? (
                <>
                  This updates {[...targets].join(", ")} exactly as shown. All changes are
                  applied together or not at all.
                  {warningCount > 0 ? (
                    <span className="mt-2 block font-medium text-amber-700">
                      {warningCount} warning{warningCount === 1 ? "" : "s"} flagged. Check them
                      before approving.
                    </span>
                  ) : null}
                </>
              ) : (
                "Nothing will be changed. The assistant can see that it was rejected."
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            placeholder="Optional note (visible to the assistant)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={decide.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={decide.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (confirm) decide.mutate(confirm);
              }}
            >
              {decide.isPending ? "Working…" : confirm === "approve" ? "Apply changes" : "Reject"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function OperationView({ op, index }: { op: PreparedOperation; index: number }) {
  const propertyLink =
    op.type === "property.update" || op.type === "transaction.create" || op.type === "compliance.create"
      ? `/properties/${op.targetId}`
      : null;
  const isCreate = op.type === "transaction.create" || op.type === "compliance.create";
  return (
    <div className="space-y-2 p-4">
      <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="text-xs font-medium text-muted-foreground">{index + 1}.</span>
        <span className="font-medium">{op.summary}</span>
        <span className="text-xs text-muted-foreground">
          {OP_LABELS[op.type] ?? op.type} ·{" "}
          {propertyLink ? (
            <Link href={propertyLink} className="underline">
              {op.targetLabel}
            </Link>
          ) : (
            op.targetLabel
          )}
        </span>
      </div>
      {op.warnings.map((w) => (
        <p key={w} className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <AlertTriangle className="size-3.5" /> {w}
        </p>
      ))}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="w-1/4 py-1 pr-2 font-medium">Field</th>
            {isCreate ? null : <th className="py-1 pr-2 font-medium">Now</th>}
            {isCreate ? null : <th className="w-6" />}
            <th className="py-1 font-medium">{isCreate ? "Value" : "After approval"}</th>
          </tr>
        </thead>
        <tbody>
          {op.changes.map((c) => (
            <tr key={c.field} className="border-t align-top">
              <td className="py-1.5 pr-2 text-muted-foreground">{c.label}</td>
              {isCreate ? null : (
                <td className="py-1.5 pr-2 text-red-700 line-through decoration-red-300">
                  <FormattedValue change={c} value={c.before} />
                </td>
              )}
              {isCreate ? null : (
                <td className="py-1.5 text-muted-foreground">
                  <ArrowRight className="size-3.5" />
                </td>
              )}
              <td className="py-1.5 font-medium text-emerald-700">
                <FormattedValue change={c} value={c.after} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
