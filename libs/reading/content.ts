import { readingConfig } from '../../config/reading';
import type { ReadingAsset, ReadingImage } from './images';

export type ReadingVideo = { provider: 'wechat'; id: string; aspectRatio: number; poster?: ReadingImage };
export type ReadingBlock = {
  id: string; text: string; kind: 'paragraph' | 'heading' | 'code' | 'markdown' | 'image' | 'video';
  video?: ReadingVideo;
  paragraph?: number; page?: number; image?: ReadingImage;
  table?: { id: string; cells: Array<{ text: string; header: boolean; colSpan: number; rowSpan: number; images?: ReadingImage[]; videos?: ReadingVideo[] }> };
  links?: Array<{ start: number; end: number; url: string }>;
  level?: number; link?: string; markdown?: string; href?: string; chapter?: string;
};
export type ReadableContent = { title: string; blocks: ReadingBlock[]; assets?: Record<string, ReadingAsset>; basePath?: string; imageSources?: string[] };
export class ReadingParseError extends Error {
  constructor(public code: 'invalid_file' | 'no_text' | 'text_too_large' | 'unsupported_encoding') { super(code); }
}
export function validateReadableContent(content: ReadableContent): ReadableContent {
  if (!content.blocks.length) throw new ReadingParseError('no_text');
  if (content.blocks.length > readingConfig.maxParagraphs || content.blocks.reduce((sum, block) => sum + block.text.length + (block.markdown?.length || 0), 0) > readingConfig.maxTextCharacters) throw new ReadingParseError('text_too_large');
  let paragraph = 0, image = 0, video = 0;
  content.blocks.forEach(block => {
    if (block.kind === 'video') block.id = `video-${++video}`;
    else if (block.kind === 'image') block.id = `image-${++image}`;
    else { block.paragraph = ++paragraph; block.id = `p-${paragraph}`; }
  });
  return content;
}
