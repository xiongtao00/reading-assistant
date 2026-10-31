"use client";

import { useEffect, useRef, useState } from 'react';
import { createReadingClient, type ReadingCloudEntry, type ReadingTrashEntry } from '@libs/reading/client';
import { useTranslation } from '@/hooks/use-translation';

export function CloudLibrary({ onOpen, onClose, onTrash }: { onOpen: (id: string) => void; onClose: () => void; onTrash: (id: string) => void }) {
  const { t } = useTranslation();
  const text = t.readingRecord;
  const dialog = useRef<HTMLDialogElement>(null);
  const [books, setBooks] = useState<ReadingCloudEntry[] | null>(null);
  const [error, setError] = useState<'loginRequired' | 'restoreFailed' | null>(null);
  const [trash, setTrash] = useState<ReadingTrashEntry[] | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [actionError, setActionError] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    dialog.current?.showModal();
    alive.current = true;
    let active = true;
    void createReadingClient().listCloudDocuments().then(result => {
      if (active) setBooks(result.books);
    }).catch(error => {
      if (active) setError(error.status === 401 ? 'loginRequired' : 'restoreFailed');
    });
    return () => { active = false; alive.current = false; };
  }, []);
  async function changeView(deleted: boolean) {
    setShowTrash(deleted); setActionError(false); setConfirmation(null);
    try {
      if (deleted) {
        const result = await createReadingClient().listTrashedDocuments();
        if (alive.current) setTrash(result.books);
      } else {
        const result = await createReadingClient().listCloudDocuments();
        if (alive.current) setBooks(result.books);
      }
    } catch { if (alive.current) setActionError(true); }
  }
  async function mutate(id: string, restore: boolean) {
    setPending(id); setActionError(false);
    try {
      const client = createReadingClient();
      if (restore) await client.restoreDocument(id);
      else { await client.trashDocument(id); onTrash(id); }
      if (!alive.current) return;
      setConfirmation(null);
      await changeView(restore);
    } catch { if (alive.current) setActionError(true); }
    finally { if (alive.current) setPending(null); }
  }
  return <dialog className="reading-web-dialog" ref={dialog} onClose={onClose} aria-labelledby="cloud-library-title">
    <div>
      <h2 id="cloud-library-title">{text.cloudLibrary}</h2>
      {!error && <button type="button" disabled={pending !== null} onClick={() => void changeView(!showTrash)}>{showTrash ? text.cloudLibrary : text.cloudTrash}</button>}
      {actionError && <p role="alert">{text.cloudActionFailed}</p>}
      {showTrash && !error ? <>
        <p>{text.cloudTrashHint}</p>
        {trash === null ? <p role="status">{text.loadingDocument}</p> : trash.length === 0 ? <p>{text.cloudTrashEmpty}</p> : <ul>{trash.map(book => <li key={book.id}>
          <strong>{book.title}</strong>
          <p>{text.cloudExpires.replace('{date}', new Date(book.purgeAt).toLocaleDateString())}</p>
          <button type="button" disabled={pending !== null} onClick={() => void mutate(book.id, true)}>{text.cloudRestore}</button>
        </li>)}</ul>}
      </> : error ? <p role="alert">{text[error]}</p> : books === null ? <p role="status">{text.loadingDocument}</p> : books.length === 0 ? <p>{text.cloudEmpty}</p> : <ul>
        {books.map(book => <li key={book.id}>
          <strong>{book.title}</strong>
          {book.downloadable && book.format !== 'web' ? <button type="button" onClick={() => { dialog.current?.close(); onOpen(book.id); }}>{text.cloudOpen}</button> : <p>{text.cloudOriginalRequired}</p>}
          {confirmation === book.id ? <div>
            <p>{text.cloudDeleteHint}</p>
            <button type="button" disabled={pending !== null} onClick={() => void mutate(book.id, false)}>{text.cloudConfirmDelete}</button>
            <button type="button" disabled={pending !== null} onClick={() => setConfirmation(null)}>{t.actions.cancel}</button>
          </div> : <button type="button" disabled={pending !== null} onClick={() => setConfirmation(book.id)}>{text.cloudDelete}</button>}
        </li>)}
      </ul>}
      <button type="button" onClick={() => dialog.current?.close()}>{t.actions.cancel}</button>
    </div>
  </dialog>;
}
