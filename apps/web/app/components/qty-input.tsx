"use client";
import { useEffect, useState, type InputHTMLAttributes } from "react";
import { fmtQty, roundQty } from "@dhagabook/shared";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "min" | "max"> & {
  value: number;
  onChange: (n: number) => void;
  /** Smallest value that may be committed (default 0.001). A box left empty keeps the last good value. */
  min?: number;
  max?: number;
};

const SHAPE = /^\d*\.?\d{0,3}$/;

/**
 * A quantity box that takes metres with decimals (12.5, 0.4). The box may be empty or half typed ("12.") while typing;
 * only a valid number at least `min` is passed up, and the last good value comes back when the box loses focus.
 */
export function QtyInput({ value, onChange, min = 0.001, max, onBlur, onFocus, ...rest }: Props) {
  const [text, setText] = useState(fmtQty(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(fmtQty(value)); }, [value, focused]);
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onFocus={(e) => { setFocused(true); onFocus?.(e); }}
      onChange={(e) => {
        const t = e.target.value.replace(",", ".");
        if (!SHAPE.test(t)) return;
        setText(t);
        const n = Number(t);
        if (t !== "" && t !== "." && Number.isFinite(n) && n >= min) onChange(Math.min(roundQty(n), max ?? Infinity));
      }}
      onBlur={(e) => { setFocused(false); setText(fmtQty(value)); onBlur?.(e); }}
    />
  );
}
