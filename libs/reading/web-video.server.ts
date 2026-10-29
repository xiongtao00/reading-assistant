import { parseHTML } from 'linkedom';
import { normalizeWebUrl } from './web-network.server';
export function wechatVideoUrl(input: string): string | undefined {
  try {
    const url = new URL(normalizeWebUrl(input));
    if (url.hostname !== 'mpvideo.qpic.cn' || !/\.mp4$/i.test(url.pathname)) return;
    url.protocol = 'https:'; return url.href;
  } catch { return; }
}
/** Read only literal URL fields from bounded video records; never evaluate page JavaScript. */
export function readWechatVideoSources(html: string): Map<string, string> {
  const document = parseHTML(html).document, result = new Map<string, string>();
  for (const script of document.querySelectorAll('script:not([src])')) {
    const source = script.textContent || '';
    const records = [...source.matchAll(/\bvideo_id\s*:\s*(['"])(wxv_[\w-]{1,80})\1/g)].slice(0, 64);
    records.forEach((match, index) => {
      const record = source.slice(match.index! + match[0].length, Math.min(records[index + 1]?.index ?? source.length, match.index! + 64000));
      const trans = /\bmp_video_trans_info\s*:\s*\[([\s\S]*?)\]/.exec(record)?.[1];
      if (!trans || /\bis_mp_video_(?:delete|forbid)\s*:\s*['"]1['"]/.test(record)) return;
      for (const value of trans.matchAll(/\burl\s*:\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) {
        const literal = value[2].replace(/\\x([\da-f]{2})|\\u([\da-f]{4})|\\(['"\\/])/gi, (_, a, b, c) => c || String.fromCharCode(parseInt(a || b, 16))).replace(/&amp;/g, '&');
        const url = wechatVideoUrl(literal); if (url) { result.set(match[2], url); break; }
      }
    });
  }
  return result;
}
