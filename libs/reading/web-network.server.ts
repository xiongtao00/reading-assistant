import http from 'node:http';
import https from 'node:https';
import { createGunzip, createInflate, createBrotliDecompress } from 'node:zlib';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { readingConfig } from '../../config/reading';
export type WebErrorCode = 'invalid_url' | 'blocked_url' | 'fetch_failed' | 'fetch_timeout' | 'web_too_large' | 'unsupported_web' | 'no_article' | 'not_found' | 'web_busy' | 'access_restricted';
export class ReadingWebError extends Error { constructor(public code: WebErrorCode) { super(code); } }
export function normalizeWebUrl(input: string): string {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new ReadingWebError('invalid_url'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 4096) throw new ReadingWebError('invalid_url');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || /\.(localhost|local|internal|home|lan)$/.test(host) || (url.port && url.port !== '80' && url.port !== '443')) throw new ReadingWebError('blocked_url');
  if (isIP(host) && !isPublicAddress(host)) throw new ReadingWebError('blocked_url');
  url.hostname = isIP(host) === 6 ? `[${host}]` : host; url.hash = '';
  return url.href;
}
export function isPublicAddress(address: string) {
  try { return ipaddr.process(address).range() === 'unicast'; } catch { return false; }
}
export type PublicResponse = { bytes: Uint8Array; url: string; contentType: string; status?: number; contentRange?: string };
export async function fetchPublicUrl(input: string, options: { maxBytes: number; timeoutMs?: number; signal?: AbortSignal; range?: string; referer?: string }): Promise<PublicResponse> {
  let current = normalizeWebUrl(input);
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs ?? readingConfig.web.requestTimeoutMs)]) : AbortSignal.timeout(options.timeoutMs ?? readingConfig.web.requestTimeoutMs);
  try {
    for (let redirects = 0; redirects <= readingConfig.web.maxRedirects; redirects++) {
      signal.throwIfAborted();
      const url = new URL(current), hostname = url.hostname.replace(/^\[|\]$/g, '');
      // Validate every DNS answer; the actual socket uses this exact address, not a second lookup.
      const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await Promise.race([
        lookup(hostname, { all: true, verbatim: true }),
        new Promise<never>((_, reject) => { if (signal.aborted) reject(signal.reason); else signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }),
      ]);
      if (!addresses.length || addresses.some(item => !isPublicAddress(item.address))) throw new ReadingWebError('blocked_url');
      const pinned = addresses.find(address => address.family === 4) || addresses[0];
      const response = await new Promise<{ bytes: Uint8Array; location?: string; contentType: string; status: number; contentRange?: string }>((resolve, reject) => {
        const request = (url.protocol === 'https:' ? https : http).request(url, {
          method: 'GET', agent: false, signal, family: pinned.family,
          lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family),
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8', Accept: 'text/html,application/xhtml+xml,image/*;q=0.8', 'Accept-Encoding': 'identity', ...(options.range ? { Range: options.range } : {}), ...(options.referer && hostname === 'mpvideo.qpic.cn' ? { Referer: options.referer } : {}) },
        }, response => {
          const status = response.statusCode || 0, location = response.headers.location;
          if ([301, 302, 303, 307, 308].includes(status) && location) { response.destroy(); resolve({ bytes: new Uint8Array(), location, contentType: '', status }); return; }
          if (status < 200 || status >= 300) { response.destroy(); reject(new ReadingWebError([401, 403, 429].includes(status) ? 'access_restricted' : 'fetch_failed')); return; }
          const encoding = (response.headers['content-encoding'] || 'identity').toLowerCase();
          const decoder = encoding === 'gzip' ? createGunzip() : encoding === 'deflate' ? createInflate() : encoding === 'br' ? createBrotliDecompress() : null;
          if (encoding !== 'identity' && !decoder) { response.destroy(); reject(new ReadingWebError('unsupported_web')); return; }
          if (Number(response.headers['content-length']) > options.maxBytes) { response.destroy(); reject(new ReadingWebError('web_too_large')); return; }
          const chunks: Buffer[] = []; let size = 0;
          const stream = decoder ? response.pipe(decoder) : response;
          if (decoder) { let wireSize = 0; response.on('data', chunk => { wireSize += chunk.length; if (wireSize > options.maxBytes) response.destroy(new ReadingWebError('web_too_large')); }); }
          response.on('error', error => { if (decoder) decoder.destroy(error); reject(error); });
          stream.on('data', (chunk: Buffer) => { size += chunk.length; if (size > options.maxBytes) { stream.destroy(new ReadingWebError('web_too_large')); response.destroy(); } else chunks.push(chunk); });
          stream.on('error', error => { response.destroy(); reject(error); });
          stream.on('end', () => resolve({ bytes: Buffer.concat(chunks), contentType: response.headers['content-type'] || '', status, contentRange: response.headers['content-range'] }));
        });
        request.on('error', reject); request.end();
      });
      if (response.location) { current = normalizeWebUrl(new URL(response.location, current).href); continue; }
      return { bytes: response.bytes, url: current, contentType: response.contentType, status: response.status, contentRange: response.contentRange };
    }
    throw new ReadingWebError('fetch_failed');
  } catch (error) {
    if (error instanceof ReadingWebError) throw error;
    throw new ReadingWebError(signal.aborted ? 'fetch_timeout' : 'fetch_failed');
  }
}
