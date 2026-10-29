"use client";
import { useState } from 'react';
import { Play } from 'lucide-react';
import { ReaderImage } from './reader-image';
import { useTranslation } from '@/hooks/use-translation';
import type { ReadingBlock } from '@libs/reading/content';
export function ReaderVideo({ video, documentId, urls }: { video: NonNullable<ReadingBlock['video']>; documentId: string; urls: Record<string, string> }) {
  const { t } = useTranslation(); const text = t.readingRecord;
  const [playing, setPlaying] = useState(false), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  const src = `/api/reading/documents/${documentId}/videos/${encodeURIComponent(video.id)}?attempt=${attempt}`;
  return <div className="reading-video" data-testid="reading-video">
    {playing ? <video key={attempt} controls playsInline autoPlay preload="metadata" src={src} aria-label={text.videoLabel} style={{ aspectRatio: video.aspectRatio }} onError={() => { setPlaying(false); setFailed(true); }}/>
      : <button type="button" className="reading-video-play" style={{ aspectRatio: video.aspectRatio }} aria-label={failed ? text.videoRetry : text.videoPlay} onClick={() => { setAttempt(value => value + 1); setPlaying(true); }}>
        {video.poster && <ReaderImage image={video.poster} urls={urls}/>}
        <span className="reading-video-play-label"><Play size={28}/>{failed ? text.videoRetry : text.videoPlay}</span>
      </button>}
    {failed && !playing && <p role="status">{text.videoFailed}</p>}
  </div>;
}
