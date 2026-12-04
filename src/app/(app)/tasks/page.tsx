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

  const data = await getTaskBoard(user.id);
  return <TaskBoard data={data} />;
}
