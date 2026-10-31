import { readingFormat } from '../../config/reading';

export function parseReadingSharedLink(raw: string): string | null {
  try {
    let url = new URL(raw);
    if (url.protocol === 'readingassistant:') {
      if (url.hostname !== 'share' || url.pathname !== '/' || url.username || url.password || url.port || url.hash || url.searchParams.getAll('url').length !== 1 || [...url.searchParams.keys()].some(key => key !== 'url')) return null;
      url = new URL(url.searchParams.get('url')!);
    }
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function parseReadingSharedFile(raw: string): { url: string; name: string } | null {
  try {
    const shared = new URL(raw);
    if (shared.protocol !== 'readingassistant:' || shared.hostname !== 'share' || shared.pathname !== '/' || shared.username || shared.password || shared.port || shared.hash) return null;
    if (shared.searchParams.getAll('file').length !== 1 || shared.searchParams.getAll('name').length !== 1) return null;
    const file = new URL(shared.searchParams.get('file')!);
    const name = shared.searchParams.get('name')!;
    if (file.protocol !== 'file:' || file.hostname || file.search || file.hash) return null;
    if (!name || name.length > 255 || /[\\/\x00-\x1f\x7f]/.test(name) || !readingFormat(name)) return null;
    return { url: file.href, name };
  } catch { return null; }
}
