import type { ReactNode } from "react";
import { NamedIcon } from "./Icon";

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="art">
        <NamedIcon name={icon} />
      </span>
      <b>{title}</b>
      <p>{description}</p>
      {action}
    </div>
  );
}
