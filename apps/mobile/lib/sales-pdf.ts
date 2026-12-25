import { api } from "./client";
import { saveFile } from "./save-file";
import { pdfFileName, pdfPath } from "./sales-pdf-util";

export { pdfFileName, pdfPath, toBase64 } from "./sales-pdf-util";

export async function fetchPdf(id: string, bill: boolean): Promise<{ data: ArrayBuffer; name: string }> {
  const r = await api.bytes(pdfPath(id, bill));
  return { data: r.data, name: r.name };
}

/** Save a document's PDF on the device. */
export async function downloadPdf(id: string, bill: boolean, number: string): Promise<void> {
  const { data } = await fetchPdf(id, bill);
  await saveFile(pdfFileName(number), new Uint8Array(data), "application/pdf");
}
