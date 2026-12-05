import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEnabledFeatureKeys } from "@/lib/features";
import { getTaskBoard } from "@/lib/tasks";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { TasksGate } from "@/components/tasks/TasksGate";

export const metadata: Metadata = {
  title: "تسک‌ها و یادآورها",
};

export default async function TasksPage() {
  const { user } = await requireUser();
  const features = await getEnabledFeatureKeys(user.id);

  if (features.tasks !== true) return <TasksGate />;

  try {
    const data = await getTaskBoard(user.id);
    return <TaskBoard data={data} />;
  } catch (error) {
    return (
      <pre
        style={{
          whiteSpace: "pre-wrap",
          direction: "ltr",
          textAlign: "left",
          padding: 16,
          fontSize: 12,
        }}
      >
        {error instanceof Error ? `${error.name}: ${error.message}\n\n${error.stack}` : String(error)}
      </pre>
    );
  }
}
