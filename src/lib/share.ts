import { assertAnalysisResult, type AnalysisResult } from "./llm";

export const MAX_ENCODED_LENGTH = 32_768;
export const MAX_DECOMPRESSED_BYTES = 131_072;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function readDecompressed(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_DECOMPRESSED_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new Error("Share payload exceeds the decompressed size limit");
      }
      chunks.push(value);
    }
  } catch (error) {
    try {
      await reader.cancel();
    } catch {
      // The reader may already be closed or cancelled.
    }
    if (error instanceof Error && error.message.includes("decompressed size limit")) {
      throw error;
    }
    throw error instanceof Error
      ? error
      : new Error("Failed to decompress share payload");
  }

  return concatChunks(chunks);
}

async function writeAndClose(
  writer: WritableStreamDefaultWriter<BufferSource>,
  bytes: BufferSource
): Promise<void> {
  try {
    await writer.write(bytes);
    await writer.close();
  } catch (error) {
    try {
      await writer.abort();
    } catch {
      // Ignore abort failures after a write/close error.
    }
    throw error instanceof Error
      ? error
      : new Error("Failed to write share payload stream");
  }
}

/**
 * Compress an AnalysisResult into a URL-safe base64 string using
 * the browser's built-in CompressionStream (deflate-raw).
 */
export async function encodeResult(result: AnalysisResult): Promise<string> {
  const json = JSON.stringify(result);
  const encoded = new TextEncoder().encode(json);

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
    return concatChunks(chunks);
  })();

  await writeAndClose(writer, encoded);
  const compressed = await readPromise;

  let binaryStr = "";
  for (let i = 0; i < compressed.length; i++) {
    binaryStr += String.fromCharCode(compressed[i]);
  }
  const b64 = btoa(binaryStr)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  return b64;
}

/**
 * Decode a base64url-compressed string back into an AnalysisResult.
 */
export async function decodeResult(encoded: string): Promise<AnalysisResult> {
  if (!encoded) {
    throw new Error("Share payload is empty");
  }
  if (encoded.length > MAX_ENCODED_LENGTH) {
    throw new Error("Share payload exceeds the encoded size limit");
  }
  if (!BASE64URL.test(encoded)) {
    throw new Error("Share payload is not valid base64url");
  }

  const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const compressed = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    compressed[i] = binary.charCodeAt(i);
  }

  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const readPromise = readDecompressed(ds.readable);

  try {
    await writeAndClose(writer, compressed);
    const decompressed = await readPromise;
    const json = new TextDecoder().decode(decompressed);
    const parsed: unknown = JSON.parse(json);
    assertAnalysisResult(parsed);
    return parsed;
  } catch (error) {
    let readError: unknown;
    try {
      await readPromise;
    } catch (caught) {
      readError = caught;
    }
    const sizeError = [error, readError].find(
      (candidate) =>
        candidate instanceof Error &&
        candidate.message.includes("decompressed size limit")
    );
    if (sizeError) throw sizeError;
    throw error instanceof Error
      ? error
      : new Error("Failed to decode share payload");
  }
}

/**
 * Generate a shareable URL containing the compressed analysis result.
 */
export async function generateShareUrl(result: AnalysisResult): Promise<string> {
  const encoded = await encodeResult(result);
  const url = new URL(window.location.origin);
  url.searchParams.set("r", encoded);
  return url.toString();
}
