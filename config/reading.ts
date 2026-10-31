export const readingConfig = {
  /** New local documents never upload content unless the user changes this mode. */
  defaultSyncMode: 'local' as const,
  defaultWebSyncMode: 'progress' as const,
  web: { videoChunkBytes: 2 * 1024 * 1024, videoUrlCacheMs: 120000, maxVideoUrlCache: 100, maxVideoRequestsPerOwner: 4, maxVideoRequests: 16, maxHtmlBytes: 5 * 1024 * 1024, maxImageBytes: 8 * 1024 * 1024, maxImageTotalBytes: 32 * 1024 * 1024, maxImages: 32, maxRedirects: 4, requestTimeoutMs: 10000, imageTimeoutMs: 8000, totalTimeoutMs: 45000 },
  maxFileBytes: 50 * 1024 * 1024,
  maxExpandedBytes: 100 * 1024 * 1024,
  maxTextCharacters: 2_000_000,
  maxParagraphs: 20000,
  maxCards: 500,
  maxMarks: 1000,
  answerTimeoutMs: 60000,
  maxAnswerRequests: 4,
  maxStateBytes: 4 * 1024 * 1024,
  autosaveDelayMs: 500,
  guestCookie: 'reading_guest',
  guestCookieMaxAge: 365 * 24 * 60 * 60,
};

export const readingSyncModes = ['local', 'progress', 'full'] as const;
export type ReadingSyncMode = typeof readingSyncModes[number];

export type ReadingFileFormat = 'pdf' | 'epub' | 'markdown' | 'txt' | 'docx';
export type ReadingFormat = ReadingFileFormat | 'web';
export const readingFileAccept = '.pdf,.epub,.md,.markdown,.txt,.docx';
export function readingFormat(name: string): ReadingFileFormat | null {
  const extension = name.toLowerCase().match(/\.([^.]+)$/)?.[1];
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  return extension === 'pdf' || extension === 'epub' || extension === 'txt' || extension === 'docx' ? extension : null;
}
