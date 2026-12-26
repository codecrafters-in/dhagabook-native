"use client";
import { useEffect, useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "min" | "max"> & { /** null: several different values, shown as Mixed. */ value: number | null; onChange: (n: number) => void; max?: number };
const show = (n: number | null) => (n == null || n === 0 ? "" : String(n));

/** A price or percent typed by hand. It may be empty or half typed ("12."); an empty box counts as 0, and every total follows while typing. */
export function NumInput({ value, onChange, max = 99999999, onBlur, onFocus, ...rest }: Props) {
  const [text, setText] = useState(show(value)), [on, setOn] = useState(false);
  useEffect(() => { if (!on) setText(show(value)); }, [value, on]);
  return <input {...rest} type="text" inputMode="decimal" autoComplete="off" value={text} placeholder={value == null ? "Mixed" : rest.placeholder ?? "0"}
    onFocus={(e) => { setOn(true); e.currentTarget.select(); onFocus?.(e); }}
    onChange={(e) => {
      const t = e.target.value.replace(/[₹,\s]/g, "");
      if (!/^\d*\.?\d{0,4}$/.test(t)) return;
      const n = Math.min(max, Number(t) || 0);
      setText(Number(t) > max ? String(max) : t); onChange(n);
    }}
    onBlur={(e) => { setOn(false); setText(show(value)); onBlur?.(e); }} />;
}
