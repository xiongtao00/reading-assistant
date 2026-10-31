"use client";
import type { ReadingCard } from '@libs/reading/session';
import { useTranslation } from './translation';

export function RelocationNote({ source }: { source: ReadingCard['relocatedFrom'] }) {
  const { t } = useTranslation(), text = t.readingRecord;
  if (!source) return null;
  return <details className="reading-relocation-note">
    <summary>{text.fileVersionProvenance}</summary>
    <blockquote>{source.sourceText}</blockquote>
    {source.method === 'manual' && <p>{text.fileVersionAnswerHint}</p>}
  </details>;
}
