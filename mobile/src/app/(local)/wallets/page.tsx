import { Suspense } from "react";
import { WalletsView } from "@/components/views/WalletsView";

export default function LocalWalletsPage() {
  return (
    <Suspense>
      <WalletsView />
    </Suspense>
  );
}
