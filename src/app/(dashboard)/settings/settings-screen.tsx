"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/use-me";
import { AiAccessCard } from "./ai-access";
import { JobsHealthCard } from "./jobs-health";
import { SettingsForm } from "./settings-form";
import { WorkspaceControl } from "./workspace-control";

export function SettingsScreen() {
  const { data: me, isLoading, isError, refetch } = useMe();

  if (isLoading) {
    return (
      <div className="max-w-2xl space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (isError || !me) {
    return (
      <div className="text-sm text-muted-foreground">
        Failed to load settings.{" "}
        <button className="underline" onClick={() => refetch()}>
          Retry
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <WorkspaceControl />
      <SettingsForm me={me} />
      <AiAccessCard />
      <JobsHealthCard />
    </div>
  );
}
