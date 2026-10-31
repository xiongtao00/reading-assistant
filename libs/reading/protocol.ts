export const readingProtocolVersion = '1';
export const readingProtocolHeader = 'x-reading-protocol';
export const readingCapabilities = {
  protocol: readingProtocolVersion,
  state: { optionalFields: ['identity', 'sourceReference', 'sourceRanges', 'relocatedFrom'] },
  syncModes: ['local', 'progress', 'full'],
  features: ['contentVersions', 'citationRelocation', 'cloudTrash'],
} as const;
export function readingProtocolStatus(value: string | null): 'legacy' | 'supported' | 'unsupported' {
  if (value === null || value === '') return 'legacy';
  return value === readingProtocolVersion ? 'supported' : 'unsupported';
}
