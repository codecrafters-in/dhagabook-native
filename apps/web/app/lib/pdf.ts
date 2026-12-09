/** A4 PDF of the printed document(s) exactly as they look on screen. The libraries load only when someone asks for a PDF. */
export async function paperToPdf(papers: HTMLElement[]): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = 210, H = 297, M = 8;
  let first = true;
  for (const el of papers) {
    // Draw a copy at a fixed paper width so a phone screen gives the same PDF as a desktop.
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;background:#fff";
    const copy = el.cloneNode(true) as HTMLElement;
    copy.style.cssText += ";border:0;border-radius:0;width:794px;max-width:none";
    box.appendChild(copy); document.body.appendChild(box);
    try {
      const c = await html2canvas(copy, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
      const img = c.toDataURL("image/jpeg", 0.88);
      const w = W - 2 * M, h = (c.height * w) / c.width, room = H - 2 * M;
      for (let y = 0, page = 0; y < h - 0.5; y += room, page++) {
        if (!first || page > 0) pdf.addPage();
        first = false;
        pdf.addImage(img, "JPEG", M, M - y, w, h);
        // Hide what the next page repeats and the bottom margin.
        pdf.setFillColor(255, 255, 255); pdf.rect(0, 0, W, M, "F"); pdf.rect(0, H - M, W, M, "F");
      }
    } finally { box.remove(); }
  }
  return pdf.output("blob");
}

/** One PDF page per element, each page exactly `mm` wide and high (A4 sheets of labels, one label per page for a roll, a poster). */
export async function pagesToPdf(pages: HTMLElement[], mm: [number, number]): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);
  const [W, H] = mm;
  const pdf = new jsPDF({ unit: "mm", format: [W, H], orientation: W > H ? "landscape" : "portrait", compress: true });
  for (const [n, el] of pages.entries()) {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:-10000px;top:0;background:#fff";
    const copy = el.cloneNode(true) as HTMLElement;
    box.appendChild(copy); document.body.appendChild(box);
    try {
      const c = await html2canvas(copy, { scale: 3.2, backgroundColor: "#ffffff", useCORS: true, logging: false });
      if (n > 0) pdf.addPage([W, H], W > H ? "landscape" : "portrait");
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, W, H);
    } finally { box.remove(); }
  }
  return pdf.output("blob");
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Phones and some desktops can hand a real file to WhatsApp through the share sheet. Returns false when this device cannot. */
export async function sharePdf(blob: Blob, name: string, text: string): Promise<boolean> {
  const file = new File([blob], name, { type: "application/pdf" });
  if (!navigator.canShare?.({ files: [file] })) return false;
  try { await navigator.share({ files: [file], text, title: name }); return true; } catch (e) { if ((e as Error).name === "AbortError") return true; return false; }
}
