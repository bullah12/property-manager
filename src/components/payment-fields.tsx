"use client";

import { Paperclip } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, ApiClientError, uploadFile } from "@/lib/api-client";
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  type PaymentMethod,
} from "@/lib/schemas/transaction";

export const RECEIPT_ACCEPT = "application/pdf,image/jpeg,image/png";

export function paymentMethodLabel(method: string | null | undefined): string | null {
  return method ? (PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method) : null;
}

export function PaymentMethodSelect({
  id,
  value,
  onChange,
  className,
}: {
  id?: string;
  value: PaymentMethod;
  onChange: (value: PaymentMethod) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as PaymentMethod)}>
      <SelectTrigger id={id} className={className ?? "w-full"}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PAYMENT_METHODS.map((m) => (
          <SelectItem key={m} value={m}>
            {PAYMENT_METHOD_LABELS[m]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Optional receipt picker for a payment form; the parent uploads on save. */
export function ReceiptPicker({
  id,
  file,
  onChange,
}: {
  id: string;
  file: globalThis.File | null;
  onChange: (file: globalThis.File | null) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Receipt (optional PDF/JPEG/PNG, ≤10 MB)</Label>
      <Input
        id={id}
        type="file"
        accept={RECEIPT_ACCEPT}
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
      {file ? <p className="text-xs text-muted-foreground">{file.name}</p> : null}
    </div>
  );
}

/** Upload a receipt and return its file id (undefined when none chosen). */
export async function uploadReceipt(file: globalThis.File | null): Promise<string | undefined> {
  if (!file) return undefined;
  return (await uploadFile("receipt", file)).data.id;
}

export async function openReceipt(fileId: string) {
  try {
    const { data } = await api.get<{ url: string }>(`/api/v1/files/${fileId}/download`);
    window.open(data.url, "_blank");
  } catch (err) {
    toast.error(err instanceof ApiClientError ? err.message : "Could not open receipt");
  }
}

/** Open an existing receipt, or attach one to a payment that has none. */
export function ReceiptButton({
  transactionId,
  receiptFileId,
  onAttached,
}: {
  transactionId: string;
  receiptFileId: string | null;
  onAttached: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  if (receiptFileId) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="h-6 px-1 text-xs"
        onClick={() => openReceipt(receiptFileId)}
      >
        <Paperclip className="size-3" /> Receipt
      </Button>
    );
  }

  async function attach(file: globalThis.File) {
    setBusy(true);
    try {
      const fileId = await uploadReceipt(file);
      await api.patch(`/api/v1/transactions/${transactionId}`, { receiptFileId: fileId });
      toast.success("Receipt attached");
      onAttached();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not attach receipt");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={RECEIPT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void attach(f);
        }}
      />
      <Button
        variant="ghost"
        size="sm"
        className="h-6 px-1 text-xs"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        <Paperclip className="size-3" /> {busy ? "Uploading…" : "Attach receipt"}
      </Button>
    </>
  );
}
