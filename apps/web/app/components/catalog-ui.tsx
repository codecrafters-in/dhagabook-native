"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Ico } from "./ds";

/** Dialog as drawn in the design (title bar, body, footer). Closes on Escape and on the backdrop; focus moves in and back out. */
export function Modal({ title, onClose, children, foot, width = 560 }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; width?: number }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input,select,button:not([aria-label=Close])")?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("keydown", esc); prev?.focus(); };
  }, [onClose]);
  return (
    <div className="cmodal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cmodal" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} style={{ maxWidth: width }}>
        <div className="cmodal-h"><h2 id={id}>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <div className="cmodal-b">{children}</div>
        {foot && <div className="cmodal-f">{foot}</div>}
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="cswitch" onClick={() => onChange(!checked)} />;
}
