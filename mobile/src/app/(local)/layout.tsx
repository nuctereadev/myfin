import type { ReactNode } from "react";
import { LocalAppShell } from "@/components/shell/LocalAppShell";

/** Layout for migrated local routes: no Prisma and no server actions. */
export default function LocalLayout({ children }: { children: ReactNode }) {
  return <LocalAppShell>{children}</LocalAppShell>;
}
