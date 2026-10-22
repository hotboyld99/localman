import { randomUUID } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import type { ResponseBody } from './types';

const TEXT_TYPES = /^(text\/|application\/(json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|ld\+json|problem\+json|x-ndjson))|\+(json|xml)\b/i;

export function isTextContentType(contentType: string): boolean {
  return TEXT_TYPES.test(contentType);
}

function charsetOf(contentType: string): string {
  return /charset=["']?([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase() ?? 'utf-8';
}

/** Wraps the raw body in a decoder for Content-Encoding (gzip, deflate, br). Unknown encodings pass through. */
export function decodeStream(body: Readable, encoding: string | undefined): Readable {
  const enc = encoding?.trim().toLowerCase();
  if (enc === 'gzip' || enc === 'x-gzip') return body.pipe(createGunzip());
  if (enc === 'deflate') return body.pipe(createInflate());
  if (enc === 'br') return body.pipe(createBrotliDecompress());
  return body;
}

function decodeText(buf: Buffer, contentType: string): string {
  try {
    return new TextDecoder(charsetOf(contentType)).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

/** No content type: treat as text unless the first KB contains NUL bytes. */
function looksBinary(chunk: Buffer): boolean {
  return chunk.subarray(0, 1024).includes(0);
}

/**
 * Reads a (decoded) body. Small text stays in memory; binary or bodies over `inlineLimit`
 * are streamed to a temp file so large downloads never sit in memory or reach the renderer.
 */
export async function readBody(
  stream: Readable,
  contentType: string,
  opts: { inlineLimitBytes: number; tempDir: string },
): Promise<{ body: ResponseBody; sizeBytes: number }> {
  let binary = contentType ? !isTextContentType(contentType) : false;
  const chunks: Buffer[] = [];
  let size = 0;
  let file: { tempId: string; path: string; out: WriteStream } | undefined;

  const toFile = () => {
    const tempId = randomUUID();
    const path = join(opts.tempDir, tempId);
    const out = createWriteStream(path);
    for (const c of chunks) out.write(c);
    chunks.length = 0;
    file = { tempId, path, out };
  };

  for await (const chunk of stream as AsyncIterable<Buffer>) {
    if (size === 0 && !contentType && looksBinary(chunk)) binary = true;
    size += chunk.length;
    if (file) {
      if (!file.out.write(chunk)) await new Promise<void>((r) => file?.out.once('drain', () => r()));
      continue;
    }
    chunks.push(chunk);
    if (binary || size > opts.inlineLimitBytes) toFile();
  }

  if (file) {
    file.out.end();
    await finished(file.out);
    return { body: { kind: 'file', tempId: file.tempId, path: file.path, binary }, sizeBytes: size };
  }
  return { body: { kind: 'text', text: decodeText(Buffer.concat(chunks), contentType) }, sizeBytes: size };
}
