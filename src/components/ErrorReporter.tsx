"use client";

import { useEffect, useState } from "react";

export default function ErrorReporter() {
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: ErrorEvent) => {
      setMsg(event?.message ?? String(event));
    };
    const rej = (event: PromiseRejectionEvent) => {
      setMsg(String(event?.reason?.message ?? event?.reason ?? "unhandled rejection"));
    };
    window.addEventListener("error", handler);
    window.addEventListener("unhandledrejection", rej);
    return () => {
      window.removeEventListener("error", handler);
      window.removeEventListener("unhandledrejection", rej);
    };
  }, []);

  if (!msg) return null;
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "#fff",
        color: "#b00",
        padding: 16,
        fontSize: 12,
        whiteSpace: "pre-wrap",
        overflow: "auto",
      }}
    >
      <b>JS ERROR:</b>
      {"\n"}
      {msg}
    </div>
  );
}
