import { Suspense } from "react";
import { SettingsView } from "@/components/views/SettingsView";

export default function LocalSettingsPage() {
  return (
    <Suspense>
      <SettingsView />
    </Suspense>
  );
}
