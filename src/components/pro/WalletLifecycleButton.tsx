"use client";

import { Archive, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { archiveWallet, deleteWallet } from "@/lib/pro-actions";

/**
 * Wallets with no financial history can be deleted forever. Wallets with
 * history can only be archived so the audit trail and reports stay intact.
 */
export function WalletLifecycleButton({
  id,
  name,
  archived,
  canDelete,
}: {
  id: string;
  name: string;
  archived: boolean;
  canDelete: boolean;
}) {
  const { open } = useModal();

  if (archived && !canDelete) return null;

  if (canDelete) {
    return (
      <button
        type="button"
        className="tact del"
        title="حذف کامل کیف پول"
        aria-label="حذف کامل کیف پول"
        onClick={() =>
          open({
            kind: "delete",
            data: {
              title: "حذف کامل کیف پول",
              message: `کیف پول «${name}» برای همیشه حذف شود؟ این کیف پول سابقه مالی ندارد، ولی حذف قابل بازگشت نیست.`,
              run: () => deleteWallet(id),
            },
          })
        }
      >
        <Trash2 />
      </button>
    );
  }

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
            message: `کیف پول «${name}» سابقه مالی دارد؛ به‌جای حذف بایگانی می‌شود. موجودی و سابقه آن حفظ می‌شود و فقط از گزینه‌های ثبت جدید حذف می‌شود.`,
            run: () => archiveWallet(id),
          },
        })
      }
    >
      <Archive />
    </button>
  );
}
