"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { formatMoney } from "@/components/money";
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
import { api, ApiClientError } from "@/lib/api-client";
import type { TenancyDto } from "@/lib/types";

function firstOfNextMonth() {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10);
}

/** Change rent from a date; months due before it keep the old rent. */
export function ChangeRentDialog({
  tenancy,
  propertyId,
  open,
  onOpenChange,
}: {
  tenancy: TenancyDto;
  propertyId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(firstOfNextMonth());
  const [note, setNote] = useState("");
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAmount((tenancy.rentAmountCents / 100).toFixed(2));
      setEffectiveFrom(firstOfNextMonth());
      setNote("");
    }
  }

  const valid = /^\d+(\.\d{1,2})?$/.test(amount) && parseFloat(amount) > 0 && !!effectiveFrom;
  const mutation = useMutation({
    mutationFn: () =>
      api.post<TenancyDto>(`/api/v1/tenancies/${tenancy.id}/rent-changes`, {
        rentAmountCents: Math.round(parseFloat(amount) * 100),
        effectiveFrom,
        note: note.trim() || null,
      }),
    onSuccess: () => {
      for (const key of [["tenancies"], ["income", propertyId], ["property", propertyId], ["properties"], ["stats"]]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      toast.success("Rent change recorded");
      onOpenChange(false);
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : "Could not change rent"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change rent</DialogTitle>
          <DialogDescription>
            Currently {formatMoney(tenancy.rentAmountCents)}/month. Months due before the date you
            choose keep their old rent. For a statutory increase, the date should match your
            Section 13 notice.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) mutation.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="cr-amount">New rent / month (£)</Label>
              <Input id="cr-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cr-date">Applies from</Label>
              <Input
                id="cr-date"
                type="date"
                min={tenancy.startDate}
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-note">Note (optional)</Label>
            <Input id="cr-note" placeholder="e.g. Section 13 notice served 1 June" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
