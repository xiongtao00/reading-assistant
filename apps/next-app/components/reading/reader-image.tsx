"use client";
import { useState } from 'react';
import { readingImageSource, resolveReadingImagePath, type ReadingImage } from '@libs/reading/images';
import { useTranslation } from '@/hooks/use-translation';

export function ReaderImage({ image, urls, basePath = '' }: { image: ReadingImage; urls: Record<string, string>; basePath?: string }) {
  const { t } = useTranslation();
  const source = readingImageSource(image.src, urls, basePath);
  return <ImageResult key={source || image.src} image={image} source={source}
    missingText={!source && !image.src.startsWith('epub-asset:') && resolveReadingImagePath(basePath, image.src) ? t.readingRecord.localImageHint : t.readingRecord.imageFailed}
    fallbackAlt={t.readingRecord.imageAlt}/>;
}
function ImageResult({ image, source, missingText, fallbackAlt }: { image: ReadingImage; source?: string; missingText: string; fallbackAlt: string }) {
  const [failed, setFailed] = useState(false);
  if (!source || failed) return <span className="reading-image-fallback" role="status">{image.alt && <span>{image.alt}</span>}<span>{missingText}</span></span>;
  return <span className="reading-image"><img src={source} alt={image.alt || fallbackAlt} width={image.width} height={image.height}
    loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)}/></span>;
}
