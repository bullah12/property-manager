"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { PropertyQuickView } from "@/lib/property-quick-view";

export type { PropertyQuickView };

export function useQuickView(status: "active" | "archived" | "all" = "active") {
  return useQuery({
    queryKey: ["properties", "quick-view", status],
    queryFn: async () =>
      (await api.get<{ today: string; items: PropertyQuickView[] }>(
        `/api/v1/properties/quick-view?status=${status}`
      )).data,
    staleTime: 15_000,
  });
}
