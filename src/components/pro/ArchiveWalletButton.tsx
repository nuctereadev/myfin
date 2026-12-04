"use client";

import { Archive } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { archiveWallet } from "@/lib/pro-actions";

export function ArchiveWalletButton({ id, name }: { id: string; name: string }) {
  const { open } = useModal();
  return (
    <button
      type="button"
      className="tact del"
      title="بایگانی کیف پول"
      aria-label="بایگانی کیف پول"
      onClick={() =>
        open({
          kind: "delete",
          data: {
            title: "بایگانی کیف پول",
            message: `کیف پول «${name}» بایگانی شود؟ موجودی و سابقه آن حفظ می‌شود و فقط از گزینه‌های ثبت جدید حذف می‌شود.`,
            run: () => archiveWallet(id),
          },
        })
      }
    >
      <Archive />
    </button>
  );
}
