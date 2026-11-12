import type { ReactNode } from "react";

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className={`fld${error ? " bad" : ""}`} htmlFor={htmlFor}>
      <span>{label}</span>
      {children}
      {hint ? (
        <i className="hint" style={{ fontStyle: "normal" }}>
          {hint}
        </i>
      ) : null}
      <em>{error ?? ""}</em>
    </label>
  );
}
