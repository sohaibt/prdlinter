import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_PDF_BYTES,
  validatePdfBytes,
} from "../src/lib/pdf-validation";

function bytesFrom(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("validatePdfBytes", () => {
  it("rejects empty files", () => {
    const result = validatePdfBytes(new Uint8Array());
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
    }
  });

  it("rejects files over 10 MiB", () => {
    const oversized = new Uint8Array(MAX_PDF_BYTES + 1);
    oversized.set(bytesFrom("%PDF-1.4"), 0);
    const result = validatePdfBytes(oversized);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 413);
    }
  });

  it("rejects files without a %PDF- header in the first 1024 bytes", () => {
    const result = validatePdfBytes(bytesFrom("not a pdf"));
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
    }

    const lateHeader = new Uint8Array(1040);
    lateHeader.set(bytesFrom("%PDF-1.4"), 1024);
    const late = validatePdfBytes(lateHeader);
    assert.equal(late.ok, false);
    if (!late.ok) {
      assert.equal(late.status, 400);
    }
  });

  it("accepts a PDF header within the first 1024 bytes", () => {
    const padded = new Uint8Array(20);
    padded.set(bytesFrom("%PDF-1.7"), 4);
    assert.deepEqual(validatePdfBytes(padded), { ok: true });
  });
});
