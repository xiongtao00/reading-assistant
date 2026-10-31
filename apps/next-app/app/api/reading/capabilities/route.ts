import { readingCapabilities } from '@libs/reading/protocol';
import { readingJson } from '@/components/reading/server-owner';
export const runtime = 'nodejs';
export async function GET() { return readingJson(readingCapabilities); }
