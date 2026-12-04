"use client";

import {
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { ChevronDown, SlidersHorizontal, Trash2, X } from "lucide-react";
import { adminUpdateUser } from "@/lib/admin-actions";
import { useToast } from "@/components/providers/ToastProvider";

export function AdminUserActions({
  userId,
  role,
  status,
  isPro,
  isSuper,
  isSelf,
}: {
  userId: string;
  role: "USER" | "ADMIN" | "SUPER_ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  isPro: boolean;
  isSuper: boolean;
  isSelf: boolean;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [days, setDays] = useState(30);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [panelPos, setPanelPos] = useState({ top: 8, left: 8 });
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    function placePanel() {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const panelWidth = 272;
      const panelHeight = 420;
      const gap = 8;
      const left = Math.min(
        Math.max(gap, rect.right - panelWidth),
        window.innerWidth - panelWidth - gap,
      );
      const top = Math.max(
        gap,
        Math.min(rect.bottom + 6, window.innerHeight - panelHeight - gap),
      );
      setPanelPos({ top, left });
    }

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && triggerRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".admin-menu")) return;
      setOpen(false);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    placePanel();
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", placePanel);
    window.addEventListener("scroll", placePanel, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", placePanel);
      window.removeEventListener("scroll", placePanel, true);
    };
  }, [open]);

  function run(input: Parameters<typeof adminUpdateUser>[0], message: string) {
    startTransition(async () => {
      try {
        const result = await adminUpdateUser(input);
        toast(result.ok ? message : result.error, result.ok ? "success" : "error");
        if (result.ok) {
          setOpen(false);
          setConfirmingDelete(false);
          setDeleteText("");
          router.refresh();
        }
      } catch (error) {
        console.error(error);
        const stale = error instanceof Error && /Server Action/i.test(error.message);
        toast(
          stale
            ? "این صفحه از نسخه قدیمی برنامه باز شده است؛ یک‌بار صفحه را رفرش کنید."
            : "عملیات انجام نشد؛ دوباره تلاش کنید.",
          "error",
        );
        router.refresh();
      }
    });
  }

  function toggleStatus() {
    if (status === "ACTIVE") {
      const confirmed = window.confirm(
        `حساب کاربر تعلیق شود؟ نشست‌های فعال او بسته می‌شود.${
          isSelf ? " (حساب خودتان قابل تعلیق نیست)" : ""
        }`,
      );
      if (!confirmed) return;
    }
    run(
      { userId, action: status === "ACTIVE" ? "SUSPEND" : "ACTIVATE" },
      status === "ACTIVE" ? "حساب تعلیق شد" : "حساب فعال شد",
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn sm ghost admin-menu-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <SlidersHorizontal size={15} />
        مدیریت
        <ChevronDown size={14} />
      </button>

      {mounted && open
        ? createPortal(
            <div
              className="admin-menu"
              style={{ top: panelPos.top, left: panelPos.left }}
              role="dialog"
              aria-label="مدیریت حساب کاربر"
            >
              <div className="admin-menu-head">
                <b>مدیریت حساب</b>
                <button
                  type="button"
                  className="tact"
                  aria-label="بستن"
                  onClick={() => setOpen(false)}
                >
                  <X />
                </button>
              </div>

              <div className="admin-menu-section">
                <small>وضعیت حساب</small>
                <button
                  type="button"
                  className="btn sm ghost"
                  disabled={pending || (isSelf && status === "ACTIVE")}
                  onClick={toggleStatus}
                >
                  {status === "ACTIVE" ? "تعلیق حساب" : "فعال‌سازی حساب"}
                </button>
              </div>

              <div className="admin-menu-section">
                <small>اشتراک حرفه‌ای</small>
                {isPro ? (
                  <>
                    <div className="admin-pro">
                      <select
                        aria-label="مدت تمدید"
                        value={days}
                        onChange={(event) => setDays(Number(event.target.value))}
                        disabled={pending}
                      >
                        <option value={7}>۷ روز</option>
                        <option value={30}>۳۰ روز</option>
                        <option value={90}>۹۰ روز</option>
                        <option value={180}>۱۸۰ روز</option>
                        <option value={365}>۳۶۵ روز</option>
                      </select>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={pending}
                        onClick={() =>
                          run(
                            { userId, action: "EXTEND_PRO", days },
                            "اشتراک حرفه‌ای تمدید شد",
                          )
                        }
                      >
                        تمدید
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn sm ghost"
                      disabled={pending}
                      onClick={() =>
                        run({ userId, action: "REVOKE_PRO" }, "دسترسی حرفه‌ای لغو شد")
                      }
                    >
                      لغو Pro
                    </button>
                  </>
                ) : (
                  <div className="admin-pro">
                    <select
                      aria-label="مدت اشتراک"
                      value={days}
                      onChange={(event) => setDays(Number(event.target.value))}
                      disabled={pending}
                    >
                      <option value={7}>۷ روز</option>
                      <option value={30}>۳۰ روز</option>
                      <option value={90}>۹۰ روز</option>
                      <option value={180}>۱۸۰ روز</option>
                      <option value={365}>۳۶۵ روز</option>
                    </select>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={pending}
                      onClick={() =>
                        run(
                          { userId, action: "GRANT_PRO", days },
                          "اشتراک حرفه‌ای فعال شد",
                        )
                      }
                    >
                      اعطای Pro
                    </button>
                  </div>
                )}
              </div>

              {isSuper ? (
                <div className="admin-menu-section">
                  <small>نقش کاربر</small>
                  <select
                    aria-label="نقش کاربر"
                    value={role}
                    disabled={pending}
                    onChange={(event) =>
                      run(
                        {
                          userId,
                          action: "SET_ROLE",
                          role: event.target.value as
                            | "USER"
                            | "ADMIN"
                            | "SUPER_ADMIN",
                        },
                        "نقش کاربر تغییر کرد",
                      )
                    }
                  >
                    <option value="USER">کاربر</option>
                    <option value="ADMIN">مدیر</option>
                    <option value="SUPER_ADMIN">مدیر ارشد</option>
                  </select>
                </div>
              ) : null}

              {isSuper && !isSelf ? (
                <div className="admin-menu-section admin-danger">
                  <small>حذف حساب</small>
                  {confirmingDelete ? (
                    <div className="admin-delete">
                      <input
                        className="admin-delete-input"
                        value={deleteText}
                        onChange={(event) => setDeleteText(event.target.value)}
                        placeholder="بنویسید: حذف"
                        aria-label="تأیید حذف حساب"
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn sm danger"
                        disabled={pending || deleteText.trim() !== "حذف"}
                        onClick={() =>
                          run({ userId, action: "DELETE_USER" }, "حساب کاربر حذف شد")
                        }
                      >
                        حذف قطعی
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn sm ghost admin-delete-trigger"
                      disabled={pending}
                      onClick={() => {
                        setConfirmingDelete(true);
                        setDeleteText("");
                      }}
                    >
                      <Trash2 size={14} />
                      حذف حساب
                    </button>
                  )}
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
