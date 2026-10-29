/** Image paths are resolved only against imported resources, never the local filesystem. */
export type ReadingAsset = { bytes: Uint8Array; type: string };
export type ReadingImage = { src: string; alt: string; width?: number; height?: number };
const imageTypes: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' };
export function readingImageType(path: string) { return imageTypes[path.toLowerCase().split('.').at(-1) || '']; }
export function resolveReadingImagePath(base: string, href: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(href.split('#')[0].split('?')[0]); } catch { return null; }
  if (!decoded || /^[a-z][a-z\d+.-]*:/i.test(decoded) || decoded.startsWith('/') || decoded.includes('\\') || decoded.includes('\0')) return null;
  const parts = base.split('/').slice(0, -1);
  for (const part of decoded.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) return null; parts.pop(); }
    else parts.push(part);
  }
  return parts.join('/');
}
export function readingImageSource(src: string, resources: Record<string, string>, base = ''): string | undefined {
  if (src.startsWith('reading-asset:')) return resources[src.slice('reading-asset:'.length)];
  if (src.startsWith('epub-asset:')) return resources[src.slice('epub-asset:'.length)];
  if (/^https?:\/\//i.test(src)) {
    try { const url = new URL(src); return url.username || url.password ? undefined : url.href; } catch { return undefined; }
  }
  if (/^data:image\/(png|jpeg|gif|webp|avif|bmp);base64,[a-z\d+/=\s]+$/i.test(src)) return src;
  const path = resolveReadingImagePath(base, src);
  return path ? resources[path] : undefined;
}
