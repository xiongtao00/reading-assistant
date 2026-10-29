export const readingConfig = {
  maxFileBytes: 50 * 1024 * 1024,
  maxExpandedBytes: 100 * 1024 * 1024,
  maxTextCharacters: 2_000_000,
  maxParagraphs: 20000,
  maxCards: 500,
  maxStateBytes: 4 * 1024 * 1024,
  autosaveDelayMs: 500,
  guestCookie: 'reading_guest',
  guestCookieMaxAge: 365 * 24 * 60 * 60,
};

export type ReadingFormat = 'pdf' | 'epub' | 'markdown' | 'txt' | 'docx';
export const readingFileAccept = '.pdf,.epub,.md,.markdown,.txt,.docx';
export function readingFormat(name: string): ReadingFormat | null {
  const extension = name.toLowerCase().match(/\.([^.]+)$/)?.[1];
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  return extension === 'pdf' || extension === 'epub' || extension === 'txt' || extension === 'docx' ? extension : null;
}
