import type { ReactNode } from "react";
import Link from "next/link";
import { Crown } from "lucide-react";

/**
 * UI-side gate for Pro pages. Server actions enforce the same entitlement
 * independently, so hiding the page is never the only protection.
 */
export function ProGate({
  enabled,
  title,
  description,
  children,
}: {
  enabled: boolean;
  title: string;
  description: string;
  children: ReactNode;
}) {
  if (enabled) return <>{children}</>;

  return (
    <div className="card flat">
      <div className="empty-state">
        <span className="art">
          <Crown />
        </span>
        <b>{title}</b>
        <p>{description}</p>
        <Link className="btn" href="/billing">
          <Crown size={16} />
          ارتقا به اشتراک حرفه‌ای
        </Link>
        <small className="muted" style={{ marginTop: 8 }}>
          دسترسی به این بخش فقط با اشتراک حرفه‌ای یا نقش مدیریتی امکان‌پذیر است.
        </small>
      </div>
    </div>
  );
}
