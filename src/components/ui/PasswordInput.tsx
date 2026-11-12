"use client";

import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  id?: string;
  /** Used for the toggle's accessible name when the field has no visible label. */
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const fieldName = label ?? "رمز عبور";

  return (
    <div className="pwd">
      <input
        id={inputId}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        dir="ltr"
        style={{ textAlign: "end" }}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={
          visible ? `مخفی کردن ${fieldName}` : `نمایش ${fieldName}`
        }
        aria-controls={inputId}
        aria-pressed={visible}
        title={visible ? "مخفی کردن رمز عبور" : "نمایش رمز عبور"}
      >
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
}
