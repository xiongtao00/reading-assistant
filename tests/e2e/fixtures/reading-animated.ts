/** Two visibly different frames plus a valid GIF comment extension for realistic byte budgets. */
export function readingAnimatedGif(minBytes = 3 * 1024 * 1024): Buffer {
  const frames = Buffer.from('R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBFAABACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7', 'base64');
  const chunks = [frames.subarray(0, -1), Buffer.from([0x21, 0xfe])];
  let remaining = Math.max(0, minBytes - frames.length);
  while (remaining > 0) { const length = Math.min(255, remaining); chunks.push(Buffer.from([length]), Buffer.alloc(length, 32)); remaining -= length; }
  chunks.push(Buffer.from([0, 0x3b])); return Buffer.concat(chunks);
}
