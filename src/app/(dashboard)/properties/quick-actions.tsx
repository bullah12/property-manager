"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { formatMoney } from "@/components/money";
import { PaymentMethodSelect, ReceiptPicker, uploadReceipt } from "@/components/payment-fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { PropertyQuickView, QuickViewCompliance } from "@/lib/property-quick-view";
import { api, ApiClientError } from "@/lib/api-client";
import type { PaymentMethod } from "@/lib/schemas/transaction";

/**
 * Quick, high-level edits for the Simple view. Each dialog does one thing
 * and calls the same API the full screens use.
 */

function localToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function centsToPounds(cents: number | null | undefined): string {
  return cents == null ? "" : (cents / 100).toFixed(2);
}

/** "" → null; otherwise integer pence, or NaN when unparseable. */
function poundsToCents(value: string): number | null {
  const trimmed = value.replace(/[£,\s]/g, "");
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : Number.NaN;
}

function errorMessage(err: unknown, fallback: string) {
  if (err instanceof ApiClientError) {
    const detail = err.details?.[0];
    return detail ? `${err.message}: ${detail.field} ${detail.issue}` : err.message;
  }
  return fallback;
}

function useInvalidateProperty(propertyId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["properties"] });
    void queryClient.invalidateQueries({ queryKey: ["property", propertyId] });
    void queryClient.invalidateQueries({ queryKey: ["stats"] });
  };
}

interface QuickEditTarget {
  id: string;
  nickname: string;
  currentMonthlyIncomeCents: number | null;
  potentialMonthlyIncomeCents: number | null;
  notes: string | null;
}

export function QuickEditDialog({
  property,
  open,
  onOpenChange,
}: {
  property: QuickEditTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const invalidate = useInvalidateProperty(property.id);
  const [nickname, setNickname] = useState("");
  const [current, setCurrent] = useState("");
  const [potential, setPotential] = useState("");
  const [notes, setNotes] = useState("");

  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    // Load values once per open, so a background refetch can't wipe typing.
    setWasOpen(open);
    if (open) {
      setNickname(property.nickname);
      setCurrent(centsToPounds(property.currentMonthlyIncomeCents));
      setPotential(centsToPounds(property.potentialMonthlyIncomeCents));
      setNotes(property.notes ?? "");
    }
  }

  const currentCents = poundsToCents(current);
  const potentialCents = poundsToCents(potential);
  const invalid =
    nickname.trim() === "" || Number.isNaN(currentCents) || Number.isNaN(potentialCents);

  const changes: Record<string, unknown> = {};
  if (nickname.trim() !== property.nickname) changes.nickname = nickname.trim();
  if (currentCents !== property.currentMonthlyIncomeCents) changes.currentMonthlyIncomeCents = currentCents;
  if (potentialCents !== property.potentialMonthlyIncomeCents) changes.potentialMonthlyIncomeCents = potentialCents;
  if ((notes.trim() || null) !== (property.notes ?? null)) changes.notes = notes.trim() || null;
  const dirty = Object.keys(changes).length > 0;

  const mutation = useMutation({
    mutationFn: () => api.patch(`/api/v1/properties/${property.id}`, changes),
    onSuccess: () => {
      invalidate();
      toast.success("Property updated");
      onOpenChange(false);
    },
    onError: (err) => toast.error(errorMessage(err, "Update failed")),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Quick edit</DialogTitle>
          <DialogDescription>
            High-level details for {property.nickname}. Use the full edit page for address,
            ownership and everything else.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalid && dirty) mutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="qe-nickname">Nickname</Label>
            <Input id="qe-nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qe-current">Current income / month (£)</Label>
              <Input
                id="qe-current"
                inputMode="decimal"
                placeholder="Not recorded"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                aria-invalid={Number.isNaN(currentCents)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qe-potential">Potential income / month (£)</Label>
              <Input
                id="qe-potential"
                inputMode="decimal"
                placeholder="Not recorded"
                value={potential}
                onChange={(e) => setPotential(e.target.value)}
                aria-invalid={Number.isNaN(potentialCents)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qe-notes">Notes</Label>
            <Textarea id="qe-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={invalid || !dirty || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordRentDialog({
  property,
  open,
  onOpenChange,
}: {
  property: PropertyQuickView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const invalidate = useInvalidateProperty(property.id);
  const tenancies = property.tenancies.filter((t) => t.thisMonth);
  const [tenancyId, setTenancyId] = useState("");
  const [amount, setAmount] = useState("");
  const [receivedOn, setReceivedOn] = useState(localToday());
  const [method, setMethod] = useState<PaymentMethod>("bank_transfer");
  const [receipt, setReceipt] = useState<globalThis.File | null>(null);

  const selected = tenancies.find((t) => t.id === tenancyId);
  const remaining = selected?.thisMonth
    ? Math.max(0, selected.thisMonth.expectedCents - selected.thisMonth.receivedCents)
    : 0;

  /** Prefill with what's outstanding (or a full month if already paid). */
  function selectTenancy(id: string) {
    setTenancyId(id);
    const month = tenancies.find((t) => t.id === id)?.thisMonth;
    if (month) {
      const left = month.expectedCents - month.receivedCents;
      setAmount(centsToPounds(left > 0 ? left : month.expectedCents));
    }
  }

  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    // Reset on open (render-time state sync; avoids refetches clobbering input).
    setWasOpen(open);
    if (open) {
      const firstUnpaid =
        tenancies.find((t) => t.thisMonth && t.thisMonth.receivedCents < t.thisMonth.expectedCents) ??
        tenancies[0];
      selectTenancy(firstUnpaid?.id ?? "");
      setReceivedOn(localToday());
      setMethod("bank_transfer");
      setReceipt(null);
    }
  }

  const amountCents = poundsToCents(amount);
  const invalid = !selected?.thisMonth || amountCents == null || Number.isNaN(amountCents) || amountCents <= 0;

  const mutation = useMutation({
    mutationFn: async () => {
      const receiptFileId = await uploadReceipt(receipt);
      return api.post("/api/v1/transactions", {
        propertyId: property.id,
        tenancyId,
        direction: "income",
        category: "rent",
        amountCents,
        occurredOn: receivedOn,
        rentPeriod: selected!.thisMonth!.period,
        paymentMethod: method,
        receiptFileId: receiptFileId ?? null,
      });
    },
    onSuccess: () => {
      invalidate();
      toast.success("Rent recorded");
      onOpenChange(false);
    },
    onError: (err) => toast.error(errorMessage(err, "Could not record rent")),
  });

  const periodLabel = new Date(`${property.rent.period}T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record rent · {periodLabel}</DialogTitle>
          <DialogDescription>{property.nickname}</DialogDescription>
        </DialogHeader>
        {tenancies.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active tenancy has rent due this month.
          </p>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!invalid) mutation.mutate();
            }}
          >
            {tenancies.length > 1 ? (
              <div className="space-y-1.5">
                <Label>Tenant</Label>
                <Select value={tenancyId} onValueChange={selectTenancy}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose tenant" />
                  </SelectTrigger>
                  <SelectContent>
                    {tenancies.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.tenantName} · {formatMoney(t.rentAmountCents)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <p className="text-sm">
                Tenant: <span className="font-medium">{selected?.tenantName}</span>
              </p>
            )}
            {selected?.thisMonth ? (
              <p className="text-xs text-muted-foreground">
                Expected {formatMoney(selected.thisMonth.expectedCents)} · already received{" "}
                {formatMoney(selected.thisMonth.receivedCents)}
                {remaining > 0 ? ` · ${formatMoney(remaining)} outstanding` : " · fully paid"}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="rr-amount">Amount (£)</Label>
                <Input
                  id="rr-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rr-date">Received on</Label>
                <Input
                  id="rr-date"
                  type="date"
                  value={receivedOn}
                  onChange={(e) => setReceivedOn(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rr-method">Paid by</Label>
              <PaymentMethodSelect id="rr-method" value={method} onChange={setMethod} />
            </div>
            <ReceiptPicker id="rr-receipt" file={receipt} onChange={setReceipt} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={invalid || mutation.isPending}>
                {mutation.isPending ? "Saving…" : "Record rent"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CompleteComplianceDialog({
  propertyId,
  item,
  open,
  onOpenChange,
}: {
  propertyId: string;
  item: QuickViewCompliance;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const invalidate = useInvalidateProperty(propertyId);
  const queryClient = useQueryClient();
  const [completedOn, setCompletedOn] = useState(localToday());

  useEffect(() => {
    if (open) setCompletedOn(localToday());
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      api.post(`/api/v1/compliance-items/${item.id}/complete`, { completedOn }),
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: ["compliance"] });
      toast.success(
        item.recurrenceMonths
          ? `${item.label} done. Next one scheduled in ${item.recurrenceMonths} months`
          : `${item.label} marked done`
      );
      onOpenChange(false);
    },
    onError: (err) => toast.error(errorMessage(err, "Could not complete item")),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark “{item.label}” done</DialogTitle>
          <DialogDescription>
            {item.recurrenceMonths
              ? `This repeats every ${item.recurrenceMonths} months, so the next due date is set from the completion date.`
              : "This item doesn't repeat and will be closed."}{" "}
            To attach a certificate, use the Compliance tab.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (completedOn) mutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="cc-date">Completed on</Label>
            <Input
              id="cc-date"
              type="date"
              value={completedOn}
              max={localToday()}
              onChange={(e) => setCompletedOn(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!completedOn || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Mark done"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
