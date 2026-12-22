export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const PDF_HEADER = "%PDF-";
const HEADER_SCAN_BYTES = 1024;

export type PdfValidationResult =
  | { ok: true }
  | { ok: false; status: 400 | 413; error: string };

/**
 * Reject empty uploads, files over 10 MiB, and buffers that do not contain a
 * PDF header in the first 1024 bytes. Call this before invoking pdfjs-dist.
 */
export function validatePdfBytes(bytes: Uint8Array): PdfValidationResult {
  if (bytes.byteLength === 0) {
    return { ok: false, status: 400, error: "PDF file is empty" };
  }

  if (bytes.byteLength > MAX_PDF_BYTES) {
    return {
      ok: false,
      status: 413,
      error: "PDF file exceeds the 10 MiB limit",
    };
  }

  const scanLength = Math.min(bytes.byteLength, HEADER_SCAN_BYTES);
  const headerWindow = new TextDecoder("latin1").decode(
    bytes.subarray(0, scanLength)
  );
  if (!headerWindow.includes(PDF_HEADER)) {
    return {
      ok: false,
      status: 400,
      error: "File is not a PDF: missing %PDF- header",
    };
  }

  return { ok: true };
}
