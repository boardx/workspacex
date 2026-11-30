type Base64Bytes = Uint8Array<ArrayBuffer> & { toBase64?: () => string };
type Base64Constructor = typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> };

export async function encodeBoardBytes(buffer: ArrayBuffer): Promise<string> {
  const bytes: Base64Bytes = new Uint8Array(buffer);
  if (bytes.toBase64) return bytes.toBase64();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return reject(new Error('BOARD_FILE_ENCODING_FAILED'));
      resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('BOARD_FILE_ENCODING_FAILED'));
    reader.readAsDataURL(new Blob([buffer], { type: 'application/octet-stream' }));
  });
}

export async function decodeBoardBytes(encoded: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytesConstructor = Uint8Array as Base64Constructor;
  if (bytesConstructor.fromBase64) return bytesConstructor.fromBase64(encoded);
  const decoded = atob(encoded);
  const bytes = new Uint8Array(decoded.length);
  const chunkSize = 1024 * 1024;
  for (let start = 0; start < bytes.length; start += chunkSize) {
    const end = Math.min(start + chunkSize, bytes.length);
    for (let index = start; index < end; index++) bytes[index] = decoded.charCodeAt(index);
    if (end < bytes.length) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return bytes;
}
