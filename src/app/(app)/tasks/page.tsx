import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEnabledFeatureKeys } from "@/lib/features";
import { getTaskBoard } from "@/lib/tasks";
import { TasksView } from "@/components/views/TasksView";

export const metadata: Metadata = {
  title: "تسک‌ها و یادآورها",
};

export default async function TasksPage() {
  const { user } = await requireUser();
  const features = await getEnabledFeatureKeys(user.id);
  const enabled = features.tasks === true;
  const data = enabled ? await getTaskBoard(user.id) : null;

  return <TasksView initialEnabled={enabled} initialData={data} />;
}
