"use client";

import { useEffect, useRef, useState } from 'react';
import { createReadingClient, type ReadingCloudEntry } from '@libs/reading/client';
import { useTranslation } from '@/hooks/use-translation';

export function CloudLibrary({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const text = t.readingRecord;
  const dialog = useRef<HTMLDialogElement>(null);
  const [books, setBooks] = useState<ReadingCloudEntry[] | null>(null);
  const [error, setError] = useState<'loginRequired' | 'restoreFailed' | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void createReadingClient().listCloudDocuments().then(result => {
      if (active) setBooks(result.books);
    }).catch(error => {
      if (active) setError(error.status === 401 ? 'loginRequired' : 'restoreFailed');
    });
    return () => { active = false; };
  }, []);
  return <dialog className="reading-web-dialog" ref={dialog} onClose={onClose} aria-labelledby="cloud-library-title">
    <div>
      <h2 id="cloud-library-title">{text.cloudLibrary}</h2>
      {error ? <p role="alert">{text[error]}</p> : books === null ? <p role="status">{text.loadingDocument}</p> : books.length === 0 ? <p>{text.cloudEmpty}</p> : <ul>
        {books.map(book => <li key={book.id}>
          <strong>{book.title}</strong>
          {book.downloadable && book.format !== 'web' ? <button type="button" onClick={() => { dialog.current?.close(); onOpen(book.id); }}>{text.cloudOpen}</button> : <p>{text.cloudOriginalRequired}</p>}
        </li>)}
      </ul>}
      <button type="button" onClick={() => dialog.current?.close()}>{t.actions.cancel}</button>
    </div>
  </dialog>;
}
