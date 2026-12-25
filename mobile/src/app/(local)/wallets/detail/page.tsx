import { Suspense } from "react";
import { WalletDetailView } from "@/components/views/WalletDetailView";

export default function LocalWalletDetailPage() {
  return (
    <Suspense>
      <WalletDetailView />
    </Suspense>
  );
}
