/** Bound the optional JSON body before parsing credentials. Old native clients
 * may continue using an unexpired access credential without a request body. */
export async function readNativeRefreshRequest(request: Request): Promise<{ refreshCredential?: string }> {
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > 1024) { await reader.cancel(); throw new Error('invalid_request'); }
    chunks.push(part.value);
  }
  if (!size) return {};
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => key !== 'refreshCredential') || typeof value.refreshCredential !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value.refreshCredential)) throw new Error('invalid_request');
  return value;
}
