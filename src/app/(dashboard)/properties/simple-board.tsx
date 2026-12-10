"use client";

import { AlertTriangle, CalendarCheck, CheckCircle2, Pencil, Plus, Search, Wallet } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DateDisplay } from "@/components/date-display";
import { Money } from "@/components/money";
import { PanelLoading } from "@/components/panel-loading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useQuickView, type PropertyQuickView } from "@/hooks/use-quick-view";
import { cn } from "@/lib/utils";
import { CompleteComplianceDialog, QuickEditDialog, RecordRentDialog } from "./quick-actions";

const RENT_STYLES: Record<string, { label: string; className: string }> = {
  paid: { label: "Paid", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  upcoming: { label: "Not due yet", className: "bg-muted text-muted-foreground" },
  due: { label: "Due", className: "bg-amber-100 text-amber-800 border-amber-200" },
  partial: { label: "Part-paid", className: "bg-amber-100 text-amber-800 border-amber-200" },
  overdue: { label: "Overdue", className: "bg-red-100 text-red-800 border-red-200" },
  vacant: { label: "No tenancy", className: "bg-muted text-muted-foreground" },
};

export function RentStatusBadge({ status }: { status: string }) {
  const style = RENT_STYLES[status] ?? RENT_STYLES.upcoming;
  return (
    <Badge variant="outline" className={style.className}>
      {style.label}
    </Badge>
  );
}

function deadlineText(daysUntil: number) {
  if (daysUntil < 0) return `${-daysUntil}d overdue`;
  if (daysUntil === 0) return "due today";
  return `in ${daysUntil}d`;
}

/**
 * Simple-view properties screen: one card per property with this month's
 * rent, the next deadline and one-click quick actions.
 */
export function SimplePropertiesBoard() {
  const query = useQuickView("active");
  const [search, setSearch] = useState("");
  const [onlyAttention, setOnlyAttention] = useState(false);

  const items = useMemo(() => {
    const all = query.data?.items ?? [];
    const term = search.trim().toLowerCase();
    return all
      .filter((p) => !onlyAttention || p.attention.length > 0)
      .filter(
        (p) =>
          !term ||
          p.nickname.toLowerCase().includes(term) ||
          p.address.toLowerCase().includes(term) ||
          p.tenancies.some((t) => t.tenantName.toLowerCase().includes(term))
      )
      .sort((a, b) => Number(b.attention.length > 0) - Number(a.attention.length > 0));
  }, [query.data, search, onlyAttention]);

  const totals = useMemo(() => {
    const all = query.data?.items ?? [];
    return {
      count: all.length,
      expected: all.reduce((s, p) => s + p.rent.expectedCents, 0),
      received: all.reduce((s, p) => s + p.rent.receivedCents, 0),
      attention: all.filter((p) => p.attention.length > 0).length,
    };
  }, [query.data]);

  if (query.isLoading) return <PanelLoading label="Loading properties…" />;
  if (query.isError || !query.data) {
    return (
      <div className="rounded-lg border p-4 text-sm text-muted-foreground">
        Properties could not be loaded.{" "}
        <button className="underline" onClick={() => query.refetch()}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Summary label="Properties" value={totals.count} />
        <Summary
          label="Rent this month"
          value={
            <>
              <Money cents={totals.received} />
              <span className="text-sm font-normal text-muted-foreground">
                {" "}
                of <Money cents={totals.expected} />
              </span>
            </>
          }
        />
        <Summary
          label="Need attention"
          value={
            <span className={totals.attention ? "text-red-600" : undefined}>{totals.attention}</span>
          }
        />
        <div className="flex items-center justify-end">
          <Button asChild>
            <Link href="/properties/new">
              <Plus className="size-4" /> New property
            </Link>
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search property, address or tenant"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button
          variant={onlyAttention ? "default" : "outline"}
          size="sm"
          onClick={() => setOnlyAttention((v) => !v)}
          aria-pressed={onlyAttention}
        >
          <AlertTriangle className="size-4" /> Needs attention
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {totals.count === 0 ? "No active properties yet." : "Nothing matches."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((p) => (
            <PropertyCard key={p.id} property={p} />
          ))}
        </div>
      )}
    </div>
  );
}

function Summary({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold">{value}</div>
    </div>
  );
}

export function PropertyCard({ property: p }: { property: PropertyQuickView }) {
  const [dialog, setDialog] = useState<null | "edit" | "rent" | "compliance">(null);
  const close = (open: boolean) => !open && setDialog(null);
  const next = p.nextCompliance;
  const canRecordRent = p.tenancies.some((t) => t.thisMonth);

  return (
    <div
      className={cn(
        "flex flex-col rounded-lg border bg-card p-4",
        p.attention.length > 0 && "border-amber-300"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/properties/${p.id}`} className="font-semibold hover:underline">
            {p.nickname}
          </Link>
          <p className="truncate text-xs text-muted-foreground" title={p.address}>
            {p.address}
          </p>
        </div>
        <RentStatusBadge status={p.rent.status} />
      </div>

      {p.attention.length > 0 ? (
        <ul className="mt-2 space-y-0.5">
          {p.attention.map((a) => (
            <li key={a} className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
              <AlertTriangle className="size-3" /> {a}
            </li>
          ))}
        </ul>
      ) : null}

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Rent this month</dt>
          <dd>
            {p.rent.status === "vacant" ? (
              "—"
            ) : (
              <>
                <Money cents={p.rent.receivedCents} />
                <span className="text-muted-foreground">
                  {" "}
                  / <Money cents={p.rent.expectedCents} />
                </span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Monthly income</dt>
          <dd>
            <Money cents={p.currentMonthlyIncomeCents} />
            {p.potentialMonthlyIncomeCents != null &&
            p.potentialMonthlyIncomeCents !== p.currentMonthlyIncomeCents ? (
              <span className="text-xs text-muted-foreground">
                {" "}
                (could be <Money cents={p.potentialMonthlyIncomeCents} />)
              </span>
            ) : null}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-muted-foreground">Tenants</dt>
          <dd className="truncate">
            {p.tenancies.length ? p.tenancies.map((t) => t.tenantName).join(", ") : "Vacant"}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-muted-foreground">Next deadline</dt>
          <dd>
            {next ? (
              <span className={cn(next.daysUntil < 0 && "font-medium text-red-600")}>
                {next.label} · <DateDisplay iso={next.dueOn} /> ({deadlineText(next.daysUntil)})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <CheckCircle2 className="size-3.5" /> Nothing open
              </span>
            )}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
        <Button size="sm" variant="outline" disabled={!canRecordRent} onClick={() => setDialog("rent")}>
          <Wallet className="size-4" /> Record rent
        </Button>
        {next ? (
          <Button size="sm" variant="outline" onClick={() => setDialog("compliance")}>
            <CalendarCheck className="size-4" /> Mark done
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => setDialog("edit")}>
          <Pencil className="size-4" /> Quick edit
        </Button>
      </div>

      <QuickEditDialog property={p} open={dialog === "edit"} onOpenChange={close} />
      <RecordRentDialog property={p} open={dialog === "rent"} onOpenChange={close} />
      {next ? (
        <CompleteComplianceDialog
          propertyId={p.id}
          item={next}
          open={dialog === "compliance"}
          onOpenChange={close}
        />
      ) : null}
    </div>
  );
}
