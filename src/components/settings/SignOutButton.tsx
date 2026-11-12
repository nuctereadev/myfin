"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useToast } from "@/components/providers/ToastProvider";

export function SignOutButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  function signOut() {
    startTransition(async () => {
      const result = await authClient.signOut();
      if (result.error) {
        toast("خروج از حساب انجام نشد", "error");
        return;
      }
      router.replace("/login");
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      className="btn ghost sm"
      onClick={signOut}
      disabled={pending}
      style={{ marginTop: 12 }}
    >
      <LogOut />
      {pending ? "در حال خروج…" : "خروج از حساب"}
    </button>
  );
}
