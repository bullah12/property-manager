"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { ChangeProposalDto } from "@/lib/change-proposals";

export type { ChangeProposalDto };

export function usePendingProposalCount() {
  return useQuery({
    queryKey: ["change-proposals", "pending-count"],
    queryFn: async () => {
      const res = await api.get<ChangeProposalDto[]>(
        "/api/v1/change-proposals?status=pending&perPage=1"
      );
      return res.meta?.total ?? 0;
    },
    refetchInterval: 30_000,
  });
}

export function useChangeProposals(status: "pending" | "decided") {
  return useQuery({
    queryKey: ["change-proposals", status],
    queryFn: async () =>
      (await api.get<ChangeProposalDto[]>(`/api/v1/change-proposals?status=${status}&perPage=50`))
        .data,
    refetchInterval: status === "pending" ? 30_000 : false,
  });
}
