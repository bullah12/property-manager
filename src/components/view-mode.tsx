"use client";

import { LayoutList, Rows3 } from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

/**
 * Simple / Advanced display preference. Simple trims the app down to the
 * day-to-day essentials (property cards, rent, deadlines, quick edits);
 * Advanced shows everything. Stored per browser; syncs across tabs.
 */
export type ViewMode = "simple" | "advanced";

const STORAGE_KEY = "pm_view_mode";
const CHANGE_EVENT = "pm-view-mode-change";

function read(): ViewMode {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "simple" ? "simple" : "advanced";
  } catch {
    return "advanced";
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function useViewMode() {
  const mode = useSyncExternalStore<ViewMode>(subscribe, read, () => "advanced");
  const setMode = useCallback((next: ViewMode) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode / storage disabled: the toggle still works for this page.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return { mode, isSimple: mode === "simple", setMode };
}

export function ViewModeToggle({ className }: { className?: string }) {
  const { mode, setMode } = useViewMode();
  const options: { value: ViewMode; label: string; icon: typeof Rows3 }[] = [
    { value: "simple", label: "Simple", icon: LayoutList },
    { value: "advanced", label: "Advanced", icon: Rows3 },
  ];
  return (
    <div
      role="group"
      aria-label="View mode"
      className={cn("inline-flex items-center rounded-md border bg-muted/40 p-0.5", className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={mode === o.value}
          onClick={() => setMode(o.value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors",
            mode === o.value
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <o.icon className="size-3.5" />
          <span className="hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
