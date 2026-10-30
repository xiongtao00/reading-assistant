"use client";
import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
export const ReadingMarkdown = memo(function ReadingMarkdown({ children }: { children: string }) {
  return <div className="reading-markdown"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{children}</a>,
    img: ({ alt }) => <span>{alt}</span>,
    table: ({ children }) => <div className="manual-markdown-table"><table>{children}</table></div>,
  }}>{children}</ReactMarkdown></div>;
});
