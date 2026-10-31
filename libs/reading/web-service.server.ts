import { readWechatVideoSources } from './web-video.server';
import { completeWebUrl } from './web-url';
import { createHash } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { parseHTML } from 'linkedom';
import { db, readingDocument, readingWebPage, readingWebImage } from '@libs/database';
import { readingConfig } from '../../config/reading';
import { getReadingDocument, openReadingDocument } from './documents';
import { getReadingImport, saveReadingImport } from './imports';
import { extractWebArticle } from './web-parser.server';
import { fetchPublicUrl, normalizeWebUrl, ReadingWebError, type PublicResponse } from './web-network.server';
import type { ReadingAsset } from './images';
import type { ReadingImportSnapshot } from './import-model';
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
export async function listWebVersions(ownerId: string, documentId: string) {
  const [page] = await db.select({ url: readingWebPage.url }).from(readingWebPage)
    .innerJoin(readingDocument, eq(readingWebPage.documentId, readingDocument.id))
    .where(and(eq(readingWebPage.documentId, documentId), eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt))).limit(1);
  if (!page) return [];
  return db.select({ id: readingDocument.id, title: readingDocument.title, fetchedAt: readingWebPage.fetchedAt }).from(readingWebPage)
    .innerJoin(readingDocument, eq(readingWebPage.documentId, readingDocument.id))
    .where(and(eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt), eq(readingWebPage.url, page.url))).orderBy(desc(readingWebPage.fetchedAt)).limit(100);
}
export async function getWebImage(ownerId: string, documentId: string, path: string) {
  const [image] = await db.select({ mediaType: readingWebImage.mediaType, data: readingWebImage.data }).from(readingWebImage)
    .innerJoin(readingDocument, eq(readingWebImage.documentId, readingDocument.id))
    .where(and(eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt), eq(readingWebImage.documentId, documentId), eq(readingWebImage.id, `${documentId}:${path}`))).limit(1);
  return image ? { bytes: Buffer.from(image.data, 'base64'), type: image.mediaType } : null;
}
function decodeHtml(response: PublicResponse) {
  if (!/^(text\/html|application\/xhtml\+xml)(;|$)/i.test(response.contentType)) throw new ReadingWebError('unsupported_web');
  const head = Buffer.from(response.bytes.subarray(0, 2048)).toString('latin1');
  const encoding = /charset\s*=\s*["']?([\w-]+)/i.exec(response.contentType)?.[1] || /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] || 'utf-8';
  try { return new TextDecoder(encoding).decode(response.bytes); } catch { throw new ReadingWebError('unsupported_web'); }
}
function imageAsset(response: PublicResponse): ReadingAsset | null {
  const bytes = response.bytes, start = Buffer.from(bytes.subarray(0, 32));
  let type: string | undefined;
  if (start.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) type = 'image/png';
  else if (start[0] === 255 && start[1] === 216 && start[2] === 255) type = 'image/jpeg';
  else if (/^GIF8[79]a/.test(start.toString('ascii'))) type = 'image/gif';
  else if (start.toString('ascii',0,4) === 'RIFF' && start.toString('ascii',8,12) === 'WEBP') type = 'image/webp';
  else if (start.toString('ascii',4,8) === 'ftyp' && /avif|avis/.test(start.toString('ascii',8,32))) type = 'image/avif';
  else if (response.contentType.split(';')[0].trim() === 'image/svg+xml') {
    const text = new TextDecoder().decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) return null;
    const root = parseHTML(text).document.querySelector('svg');
    if (!root) return null;
    for (const node of root.querySelectorAll('script,foreignObject,style,iframe,object,embed,link,animate,animateMotion,animateTransform,set')) node.remove();
    for (const node of [root, ...root.querySelectorAll('*')]) for (const attribute of [...node.attributes]) {
      if (/^on/i.test(attribute.name) || attribute.name === 'style' || (/href$/i.test(attribute.name) && !attribute.value.startsWith('#')) || (/url\(/i.test(attribute.value) && !/^url\(\s*['"]?#/.test(attribute.value))) node.removeAttribute(attribute.name);
    }
    return { bytes: new TextEncoder().encode(root.outerHTML), type: 'image/svg+xml' };
  }
  return type ? { bytes, type } : null;
}
const inFlight = new Set<string>();
export async function importWebPage(ownerId: string, input: { url?: string; documentId?: string; preserveHistory?: boolean }, fetcher = fetchPublicUrl, externalSignal?: AbortSignal) {
  if (inFlight.has(ownerId) || inFlight.size >= 4) throw new ReadingWebError('web_busy');
  inFlight.add(ownerId);
  try {
    externalSignal?.throwIfAborted();
    let previous: ReadingImportSnapshot | null = null;
    let storedUrl: string | undefined;
    if (input.documentId) {
      previous = await getReadingImport(ownerId, input.documentId);
      if (previous && previous.source.kind !== 'web') throw new ReadingWebError('not_found');
      if (!previous) {
        const [page] = await db.select({ url: readingWebPage.url }).from(readingWebPage)
          .innerJoin(readingDocument, eq(readingWebPage.documentId, readingDocument.id))
          .where(and(eq(readingWebPage.documentId, input.documentId), eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt))).limit(1);
        if (!page) throw new ReadingWebError('not_found');
        storedUrl = page.url;
      }
    }
    const url = normalizeWebUrl(previous?.source.kind === 'web' ? previous.source.url : storedUrl || completeWebUrl(input.url || ''));
    if (!previous) {
      // A URL opens the live source. Stored content is used only for version comparison
      // and missing-image recovery; historical versions have a separate GET entry point.
      const [latest] = await db.select({ id: readingDocument.id }).from(readingWebPage)
        .innerJoin(readingDocument, eq(readingWebPage.documentId, readingDocument.id))
        .where(and(eq(readingDocument.ownerId, ownerId), isNull(readingDocument.deletedAt), eq(readingWebPage.url, url))).orderBy(desc(readingWebPage.checkedAt)).limit(1);
      if (latest) previous = await getReadingImport(ownerId, latest.id);
    }
    const deadline = AbortSignal.timeout(readingConfig.web.totalTimeoutMs);
    const signal = externalSignal ? AbortSignal.any([deadline, externalSignal]) : deadline;
    const response = await fetcher(url, { maxBytes: readingConfig.web.maxHtmlBytes, signal });
    const { content, images } = extractWebArticle(decodeHtml(response), response.url);
    const assets: Record<string, ReadingAsset> = {}; let total = 0;
    // Commit in document order so the size budget never picks different images merely because
    // one host responded faster. Keep only one bounded batch of uncommitted image bytes.
    for (let start = 0; start < images.length; start += 4) {
      const batch = images.slice(start, start + 4);
      const results = await Promise.all(batch.map(async image => {
        let asset: ReadingAsset | null = null;
        for (let attempt = 0; attempt < 2 && !signal.aborted && !asset; attempt++) {
          try {
            asset = imageAsset(image.inline ? { ...image.inline, url: response.url } : await fetcher(image.url, { maxBytes: readingConfig.web.maxImageBytes, timeoutMs: readingConfig.web.imageTimeoutMs, signal }));
            break; // Unsupported image formats do not benefit from a retry.
          } catch (error) {
            // Retry transient failures once, within the shared import deadline.
            if (!(error instanceof ReadingWebError) || !['fetch_timeout', 'fetch_failed'].includes(error.code)) break;
          }
        }
        if (!asset && previous?.resources.some(resource => resource.path === image.path)) asset = await getWebImage(ownerId, previous.documentId, image.path);
        return asset;
      }));
      results.forEach((asset, index) => {
        if (asset && total + asset.bytes.byteLength <= readingConfig.web.maxImageTotalBytes) { total += asset.bytes.byteLength; assets[batch[index].path] = asset; }
      });
    }
    externalSignal?.throwIfAborted();
    content.assets = assets;
    // Ignore fetch time and source markup noise. Text, final URL and actual images define a version.
    const resources = Object.entries(assets).sort(([a],[b]) => a.localeCompare(b)).map(([path, asset]) => ({ path, fingerprint: hash(asset.bytes) }));
    const fingerprint = hash(JSON.stringify({ url, finalUrl: response.url, title: content.title, blocks: content.blocks, resources }));
    externalSignal?.throwIfAborted();
    const document = await openReadingDocument(ownerId, fingerprint, content.title, 'web');
    const source = { kind: 'web' as const, url, finalUrl: response.url, fetchedAt: new Date().toISOString(), fingerprint, ...(previous ? { previousDocumentId: previous.documentId } : {}) };
    // URL sync keeps the fetched body transient by default. A user opt-in stores
    // the immutable structured snapshot and image resources for historical use.
    const snapshot = input.preserveHistory !== false
      ? await saveReadingImport(ownerId, document.id, source, content)
      : { documentId: document.id, snapshotId: fingerprint, modelVersion: 1 as const, parser: { id: 'reading-web', version: '1' }, createdAt: new Date().toISOString(), source, content: { title: content.title, blocks: content.blocks, ...(content.imageSources ? { imageSources: content.imageSources } : {}) }, resources: [] } as ReadingImportSnapshot;
    for (const resource of snapshot.resources) {
      const asset = assets[resource.path];
      if (asset && hash(asset.bytes) === resource.fingerprint) await db.insert(readingWebImage).values({ id: `${document.id}:${resource.path}`, documentId: document.id, path: resource.path, mediaType: asset.type, data: Buffer.from(asset.bytes).toString('base64') }).onConflictDoNothing({ target: readingWebImage.id });
    }
    await db.insert(readingWebPage).values({ documentId: document.id, url, fetchedAt: source.fetchedAt, checkedAt: new Date().toISOString() }).onConflictDoUpdate({ target: readingWebPage.documentId, set: { checkedAt: new Date().toISOString() } });
    return { document: (await getReadingDocument(ownerId, document.id))!, snapshot, versions: await listWebVersions(ownerId, document.id), unchanged: previous?.documentId === document.id };
  } finally { inFlight.delete(ownerId); }
}

const videoUrls = new Map<string, { url: string; expires: number }>();
const videoRequests = new Map<string, number>();
/** Bounded range relay: signed CDN URLs remain transient and never enter immutable snapshots. */
export async function getWebVideo(ownerId: string, documentId: string, videoId: string, rangeHeader: string | null, signal?: AbortSignal, fetcher = fetchPublicUrl) {
  const snapshot = await getReadingImport(ownerId, documentId);
  if (!snapshot || snapshot.source.kind !== 'web' || new URL(snapshot.source.finalUrl).hostname !== 'mp.weixin.qq.com' || !snapshot.content.blocks.some(block => block.video?.id === videoId || block.table?.cells.some(cell => cell.videos?.some(video => video.id === videoId)))) throw new ReadingWebError('not_found');
  const match = rangeHeader === null ? null : /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
  if (rangeHeader !== null && !match) throw new ReadingWebError('invalid_url');
  const start = Number(match?.[1] || 0), requestedEnd = match?.[2] ? Number(match[2]) : Infinity;
  if (!Number.isSafeInteger(start) || start < 0 || start > 2 ** 40 || requestedEnd < start || (requestedEnd !== Infinity && !Number.isSafeInteger(requestedEnd))) throw new ReadingWebError('invalid_url');
  const chunkBytes = readingConfig.web.videoChunkBytes, end = Math.min(requestedEnd, start + chunkBytes - 1);
  if ((videoRequests.get(ownerId) || 0) >= readingConfig.web.maxVideoRequestsPerOwner || [...videoRequests.values()].reduce((a, b) => a + b, 0) >= readingConfig.web.maxVideoRequests) throw new ReadingWebError('web_busy');
  videoRequests.set(ownerId, (videoRequests.get(ownerId) || 0) + 1);
  const key = `${ownerId}:${documentId}:${videoId}`;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      signal?.throwIfAborted();
      let cached = videoUrls.get(key);
      if (!cached || cached.expires < Date.now()) {
        const page = await fetcher(snapshot.source.url, { maxBytes: readingConfig.web.maxHtmlBytes, signal });
        if (new URL(page.url).hostname !== 'mp.weixin.qq.com') throw new ReadingWebError('unsupported_web');
        const html = decodeHtml(page);
        // Also applies the normal article/verification checks before accepting new metadata.
        extractWebArticle(html, page.url);
        const url = readWechatVideoSources(html).get(videoId);
        if (!url) throw new ReadingWebError('unsupported_web');
        cached = { url, expires: Date.now() + readingConfig.web.videoUrlCacheMs };
        if (videoUrls.size >= readingConfig.web.maxVideoUrlCache) videoUrls.delete(videoUrls.keys().next().value!);
        videoUrls.set(key, cached);
      }
      try {
        const media = await fetcher(cached.url, { maxBytes: chunkBytes, signal, range: `bytes=${start}-${end}`, referer: 'https://mp.weixin.qq.com/' });
        if (!/^video\/mp4(?:;|$)/i.test(media.contentType)) throw new ReadingWebError('unsupported_web');
        const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(media.contentRange || '');
        if (range && Number.isSafeInteger(Number(range[3])) && Number(range[1]) === start && Number(range[2]) <= end && Number(range[2]) - start + 1 === media.bytes.length && Number(range[3]) > Number(range[2])) return { bytes: media.bytes, contentRange: media.contentRange, status: 206 };
        if (start === 0 && media.status === 200) return { bytes: media.bytes, contentRange: undefined, status: 200 };
        throw new ReadingWebError('unsupported_web');
      } catch (error) {
        videoUrls.delete(key);
        if (attempt || !(error instanceof ReadingWebError) || !['access_restricted', 'fetch_failed'].includes(error.code)) throw error;
      }
    }
    throw new ReadingWebError('fetch_failed');
  } finally { const count = (videoRequests.get(ownerId) || 1) - 1; if (count) videoRequests.set(ownerId, count); else videoRequests.delete(ownerId); }
}
