import { Suspense } from "react";
import { TasksView } from "@/components/views/TasksView";

export default function LocalTasksPage() {
  return (
    <Suspense>
      <TasksView />
    </Suspense>
  );
}
