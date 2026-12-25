"use client";

import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { TaskBoardData } from "@/lib/types";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { TasksGate } from "@/components/tasks/TasksGate";

export function TasksView({
  initialEnabled,
  initialData,
}: {
  initialEnabled?: boolean;
  initialData?: TaskBoardData | null;
} = {}) {
  const { data: state, error, loading } = useAdapterQuery(
    initialEnabled !== undefined
      ? { enabled: initialEnabled, data: initialData ?? null }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const prefs = await store.settings.getFeaturePreferences();
      const enabled = prefs.enabled.tasks === true;
      const data = enabled ? ((await store.tasks.list()) as TaskBoardData) : null;
      return { enabled, data };
    },
    [],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  if (!state.enabled || !state.data) return <TasksGate />;

  return <TaskBoard data={state.data} />;
}
