import { open } from 'node:fs/promises';
import { checkFileUploadSize, FILE_UPLOAD_MAX_BYTES } from '../typescript/src/index.js';

/** Reads at most one file upload from a byte stream and throws AgentHostError if it is too large. */
export async function readUploadBytes(source                       , capacity = FILE_UPLOAD_MAX_BYTES)                  {
  let bytes = Buffer.allocUnsafe(capacity);
  let size = 0;
  for await (const chunk of source) {
    const next = size + chunk.length;
    checkFileUploadSize(next);
    if (next > bytes.length) {
      const larger = Buffer.allocUnsafe(FILE_UPLOAD_MAX_BYTES);
      bytes.copy(larger, 0, 0, size);
      bytes = larger;
    }
    chunk.copy(bytes, size);
    size = next;
  }
  return bytes.subarray(0, size);
}

/** Reads a local upload with its size checked before and during the read. */
export async function readUploadFile(path        )                  {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    checkFileUploadSize(size);
    return await readUploadBytes(file.createReadStream(), size);
  } finally {
    await file.close();
  }
}

export function uploadTextBytes(text        )         {
  checkFileUploadSize(Buffer.byteLength(text, 'utf8'));
  return Buffer.from(text, 'utf8');
}

export function uploadBase64Bytes(text        )         {
  if (Buffer.byteLength(text, 'base64') > FILE_UPLOAD_MAX_BYTES) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/_-';
    const maxDigits = Math.ceil((FILE_UPLOAD_MAX_BYTES + 1) * 4 / 3);
    let digits = 0;
    for (let i = 0; i < text.length && digits < maxDigits; i++) {
      const char = String.fromCharCode(text.charCodeAt(i) & 0xff);
      if (char === '=') break;
      if (alphabet.includes(char)) digits++;
    }
    checkFileUploadSize(Math.floor(digits * 3 / 4));
  }
  return Buffer.from(text, 'base64');
}
