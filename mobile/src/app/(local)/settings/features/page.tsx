import { Suspense } from "react";
import { FeaturesView } from "@/components/views/FeaturesView";

export default function LocalFeaturesPage() {
  return (
    <Suspense>
      <FeaturesView />
    </Suspense>
  );
}
