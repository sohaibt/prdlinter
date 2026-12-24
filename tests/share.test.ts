import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AnalysisResult } from "../src/lib/llm";
import {
  MAX_DECOMPRESSED_BYTES,
  MAX_ENCODED_LENGTH,
  decodeResult,
  encodeResult,
} from "../src/lib/share";

const valid: AnalysisResult = {
  overall_score: 82,
  overall_verdict: "Solid draft with a few gaps.",
  dimensions: [
    {
      name: "Problem",
      score: 8,
      status: "pass",
      issues: [],
      suggestions: ["Keep the user quote."],
    },
  ],
};

async function compressRaw(bytes: Uint8Array): Promise<string> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const readPromise = (async () => {
    const reader = cs.readable.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const total = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  })();
  await writer.write(bytes as BufferSource);
  await writer.close();
  const compressed = await readPromise;
  let binaryStr = "";
  for (let i = 0; i < compressed.length; i++) {
    binaryStr += String.fromCharCode(compressed[i]);
  }
  return btoa(binaryStr).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("share encode/decode", () => {
  it("round-trips an analysis result", async () => {
    const encoded = await encodeResult(valid);
    const decoded = await decodeResult(encoded);
    assert.deepEqual(decoded, valid);
  });

  it("rejects invalid base64url characters", async () => {
    await assert.rejects(() => decodeResult("abc+def"), /base64url/);
  });

  it("rejects an empty string", async () => {
    await assert.rejects(() => decodeResult(""), /empty/);
  });

  it("rejects oversized encoded input", async () => {
    await assert.rejects(
      () => decodeResult("A".repeat(MAX_ENCODED_LENGTH + 1)),
      /encoded size limit/
    );
  });

  it("rejects a corrupt deflate payload", async () => {
    await assert.rejects(() => decodeResult("AAAA"));
  });

  it("rejects a zip bomb that exceeds the decompressed size limit", async () => {
    const bomb = new TextEncoder().encode("A".repeat(MAX_DECOMPRESSED_BYTES + 1));
    const encoded = await compressRaw(bomb);
    assert.ok(encoded.length < MAX_ENCODED_LENGTH);
    await assert.rejects(() => decodeResult(encoded), /decompressed size limit/);
  });

  it("rejects valid compressed JSON that fails schema validation", async () => {
    const encoded = await compressRaw(
      new TextEncoder().encode(JSON.stringify({ overall_score: 10 }))
    );
    await assert.rejects(() => decodeResult(encoded), /overall_verdict|dimensions/);
  });
});
