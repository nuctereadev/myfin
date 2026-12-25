import { Suspense } from "react";
import { DocumentsView } from "@/components/views/DocumentsView";

export default function LocalDocumentsPage() {
  return (
    <Suspense>
      <DocumentsView />
    </Suspense>
  );
}
