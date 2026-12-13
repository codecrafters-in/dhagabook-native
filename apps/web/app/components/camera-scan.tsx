"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./acct-ui";
import { Btn } from "./ds";

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o?: { formats?: string[] }) => Detector;
const ctor = (): DetectorCtor | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector);

/** True when this browser can read barcodes from the camera (Chrome and Edge on phones and desktops). Elsewhere the scan field takes a scanner or typing. */
export const cameraScanSupported = () => !!ctor() && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** Reads one barcode or QR code from the camera at a time and hands it over; stays open so many rolls can be scanned in a row. */
export function CameraScan({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), last = useRef({ code: "", at: 0 }), cb = useRef(onCode);
  const [err, setErr] = useState<string>(), [seen, setSeen] = useState("");
  cb.current = onCode;
  useEffect(() => {
    let stop = false, stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    const Det = ctor();
    if (!Det) { setErr("This browser cannot scan with the camera. Type the code or use a scanner."); return; }
    const det = new Det();
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then((s) => {
      if (stop) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; const v = video.current!; v.srcObject = s; void v.play();
      const tick = async () => {
        if (stop) return;
        try {
          const found = v.videoWidth ? await det.detect(v) : [];
          const code = found[0]?.rawValue, now = Date.now();
          if (code && (code !== last.current.code || now - last.current.at > 2500)) { last.current = { code, at: now }; setSeen(code); cb.current(code); }
        } catch { /* a frame that cannot be read is skipped */ }
        timer = setTimeout(() => void tick(), 300);
      };
      void tick();
    }, () => setErr("Allow the camera to scan. You can still type the code."));
    return () => { stop = true; if (timer) clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal title="Scan with the camera" onClose={onClose} footer={<Btn onClick={onClose}>Done scanning</Btn>}>
      {err ? <p className="err" role="alert">{err}</p> : <video ref={video} playsInline muted style={{ width: "100%", maxHeight: 320, background: "#000", borderRadius: 8 }} />}
      {seen && <p className="sub" style={{ margin: "8px 0 0" }}>Last read: {seen}</p>}
    </Modal>
  );
}
