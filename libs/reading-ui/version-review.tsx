"use client";
import { lazy, Suspense, useState } from 'react';
import type { ReadingFileView } from '@libs/reading/workspace';
import { validateManualRelocation, type ReadingManualRelocation } from '@libs/reading/content-update';
import { PdfViewer } from './pdf-viewer';
import { useTranslation } from './translation';

const TextViewer = lazy(() => import('./text-viewer').then(module => ({ default: module.TextViewer })));
type VersionUpdate = NonNullable<ReadingFileView['versionUpdate']>;

export function VersionReview({ update, loading, error, onCancel, onConfirm }: {
  update: VersionUpdate; loading: boolean; error: boolean; onCancel: () => void;
  onConfirm: (selected: string[], manual: ReadingManualRelocation[]) => void;
}) {
  const { t } = useTranslation(), text = t.readingRecord;
  const [selected, setSelected] = useState(() => update.items.filter(item => item.status === 'matched').map(item => `${item.kind}:${item.id}`));
  const [manual, setManual] = useState<Record<string, ReadingManualRelocation>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selection, setSelection] = useState<ReadingManualRelocation | null>(null);
  const [selectionError, setSelectionError] = useState(false);
  const [page, setPage] = useState(1), [scale, setScale] = useState(1.25);
  const active = update.items.find(item => `${item.kind}:${item.id}` === activeId);
  const viewerProps = {
    currentPage: page, scale, onPageChange: setPage, onScaleChange: setScale,
    onTextSelect: (quote: string, page: number, top: number, ranges?: ReadingManualRelocation['ranges']) => {
      if (!activeId) return;
      setSelectionError(false); setSelection({ id: activeId, quote, page, top, ranges: ranges || [] });
    },
  };
  return <div className={active ? 'reading-version-review is-selecting' : 'reading-version-review'}>
    <h2 id="reading-version-title">{text.fileVersionPreview}</h2>
    <p>{update.name}</p>
    {active ? <>
      <p>{text.fileVersionSelectHint}</p>
      {active.question && <p className="reading-version-quote">{active.question}</p>}
      <p className="reading-version-quote"><strong>{text.fileVersionOldPassage}</strong> {active.quote}</p>
      <div className="reading-version-viewer" data-testid="reading-version-viewer">
        <Suspense fallback={<p role="status">{t.common.loading}</p>}>
          {update.format === 'pdf' ? <PdfViewer src={update.url} {...viewerProps}/> : <TextViewer documentId={update.id} content={update.content} markers={[]} onMarkerClick={() => {}} {...viewerProps}/>}
        </Suspense>
      </div>
      {selection && <p className="reading-version-quote"><strong>{text.fileVersionNewPassage}</strong> {selection.quote}</p>}
      {selectionError && <p role="alert">{text.fileVersionSelectionFailed}</p>}
      <div className="reading-web-dialog-actions">
        <button type="button" disabled={loading} onClick={() => { setActiveId(null); setSelection(null); }}>{text.fileVersionFinishSelection}</button>
        <button type="button" disabled={loading || !selection} onClick={() => {
          if (!selection) return;
          try {
            const checked = validateManualRelocation(update.snapshot, selection);
            setManual(previous => ({ ...previous, [checked.id]: checked }));
            setSelected(previous => previous.includes(checked.id) ? previous : [...previous, checked.id]);
            setActiveId(null); setSelection(null); window.getSelection()?.removeAllRanges();
          } catch { setSelectionError(true); }
        }}>{text.fileVersionUsePassage}</button>
      </div>
    </> : <>
      <p>{text.fileVersionPreviewHint}</p>
      {!update.items.length && <p>{text.fileVersionNoResults}</p>}
      {update.items.map(item => {
        const id = `${item.kind}:${item.id}`, reviewed = manual[id];
        const status = reviewed ? text.fileVersionManual : item.status === 'matched' ? item.method === 'context' ? text.fileVersionContext : text.fileVersionMatched : item.status === 'ambiguous' ? text.fileVersionAmbiguous : item.status === 'pdfReview' ? text.fileVersionPdfReview : text.fileVersionMissing;
        return <div className="reading-version-result" key={id}>
          <label className="reading-version-item">
            <input type="checkbox" disabled={loading || (!reviewed && item.status !== 'matched')} checked={selected.includes(id)} onChange={event => setSelected(previous => event.target.checked ? [...previous, id] : previous.filter(value => value !== id))}/>
            <span><strong>{item.kind === 'card' ? text.fileVersionCard : text.fileVersionMark}</strong>{item.question && <small>{item.question}</small>}<small>{item.quote}</small><small>{status}</small>{reviewed && <small>{text.fileVersionNewPassage}: {reviewed.quote}</small>}</span>
          </label>
          <button type="button" disabled={loading} onClick={() => { setActiveId(id); setSelection(null); setSelectionError(false); }}>{text.fileVersionSelectPassage}</button>
        </div>;
      })}
      {error && <p role="alert">{text.fileVersionFailed}</p>}
      <div className="reading-web-dialog-actions">
        <button type="button" disabled={loading} onClick={onCancel}>{text.fileVersionCancel}</button>
        <button type="button" disabled={loading} onClick={() => onConfirm(selected, Object.values(manual).filter(item => selected.includes(item.id)))}>{text.fileVersionConfirm}</button>
      </div>
    </>}
  </div>;
}
