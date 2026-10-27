"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Check, Eye, FileUp, Heart, LoaderCircle, MapPin, Sparkles, X } from "lucide-react";
import { PdfViewer } from "@/components/reading/pdf-viewer";
import { useTranslation } from "@/hooks/use-translation";
import { ReadingAutosave, type ReadingView } from "@libs/reading/autosave";
import { activateFile, cacheReadingFile, deactivateFile, loadActiveFile, removeCachedFile } from "@libs/reading/file-cache";
import type { ReadingCard, ReadingDocument, ReadingState } from "@libs/reading/session";

export default function Home() {
  const { t } = useTranslation(); const text = t.readingRecord;
  const [previewUrl, setPreviewUrl] = useState("");
  const previewRef = useRef("");
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState<ReadingView | null>(null);
  const active = useRef<ReadingAutosave | null>(null);
  const sequence = useRef(0);
  const cachedFileId = useRef<string | null>(null);
  const [cacheWarning, setCacheWarning] = useState("");
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [scope, setScope] = useState<'guest' | 'account'>('guest');
  const [selectedText, setSelectedText] = useState("");
  const [selectionTop, setSelectionTop] = useState(16);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [restored, setRestored] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [highlightCard, setHighlightCard] = useState<string | null>(null);
  const cards = reading?.document.state.cards || [];
  const currentPage = reading?.document.state.currentPage || 1;
  const scale = reading?.document.state.scale || 1.25;
  const patch = useCallback((update: Partial<ReadingState>, immediate = false) => {
    const session = active.current;
    if (session) session.update({ ...session.document.state, ...update }, immediate);
  }, []);
  const onPageChange = useCallback((page: number) => patch({ currentPage: page }), [patch]);
  const onScaleChange = useCallback((value: number) => patch({ scale: value }), [patch]);
  useEffect(() => {
    void restoreFile();
    const flush = () => { void active.current?.flush(); };
    const online = () => { void active.current?.flush(); };
    const leave = (event: BeforeUnloadEvent) => {
      if (active.current?.dirty) { flush(); event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('online', online);
    window.addEventListener('beforeunload', leave);
    return () => {
      sequence.current++;
      active.current?.dispose();
      URL.revokeObjectURL(previewRef.current);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('online', online);
      window.removeEventListener('beforeunload', leave);
    };
  }, []);
  async function upload(file?: File) {
    if (!file) return;
    const request = ++sequence.current;
    setLoading(true); setError(""); setGenerating(false);
    await active.current?.flush();
    try {
      const response = await fetch('/api/reading/parse', {
        method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file,
      });
      if (!response.ok) throw new Error('open failed');
      const data = await response.json() as { document: ReadingDocument; scope: 'guest' | 'account' };
      if (sequence.current !== request) return;
      let nextCache: string | null = null;
      const previousCache = cachedFileId.current;
      try {
        nextCache = await cacheReadingFile(file, data.document.id);
        if (sequence.current !== request) { void removeCachedFile(nextCache).catch(() => {}); return; }
        activateFile(nextCache); cachedFileId.current = nextCache; setCacheWarning('');
      } catch {
        if (sequence.current !== request) return;
        if (nextCache) void removeCachedFile(nextCache).catch(() => {});
        try { deactivateFile(); } catch { /* Browser storage is unavailable. */ }
        cachedFileId.current = null; setCacheWarning(text.fileCacheFailed);
      }
      if (previousCache) void removeCachedFile(previousCache).catch(() => {});
      openSession(data.document, file, data.scope, request);
      setRestoreFailed(false);
    } catch { if (sequence.current === request) setError(text.openFailed); }
    finally { if (sequence.current === request) setLoading(false); }
  }
  function openSession(document: ReadingDocument, file: File, nextScope: 'guest' | 'account', request: number) {
    active.current?.dispose();
    let session: ReadingAutosave | undefined;
    session = new ReadingAutosave(document, view => {
      if ((!session && sequence.current === request) || active.current === session) setReading(view);
    });
    active.current = session;
    URL.revokeObjectURL(previewRef.current);
    previewRef.current = URL.createObjectURL(file);
    setPreviewUrl(previewRef.current); setFileName(file.name); setScope(nextScope);
    setSelectedText(''); setHighlightCard(null);
    setRestored(document.revision > 0 || session.document.state.cards.length > 0);
  }
  async function restoreFile() {
    const request = ++sequence.current;
    setLoading(true); setError(''); setRestoreFailed(false);
    try {
      const cached = await loadActiveFile();
      if (!cached || sequence.current !== request) return;
      cachedFileId.current = cached.id;
      const response = await fetch(`/api/reading/documents/${cached.documentId}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (sequence.current !== request) return;
      if (response.status === 404) {
        deactivateFile(); cachedFileId.current = null; void removeCachedFile(cached.id).catch(() => {});
        throw new Error('Cached document is not owned by the current session');
      }
      if (!response.ok) throw new Error('Restore failed');
      const data = await response.json() as { document: ReadingDocument; scope: 'guest' | 'account' };
      if (sequence.current !== request) return;
      cachedFileId.current = cached.id;
      openSession(data.document, new File([cached.blob], cached.name, { type: cached.type }), data.scope, request);
      setRestored(true);
    } catch {
      if (sequence.current === request) { setError(text.restoreFailed); setRestoreFailed(true); }
    } finally { if (sequence.current === request) setLoading(false); }
  }
  async function closeFile() {
    const session = active.current;
    if (!session || loading) return;
    const request = ++sequence.current;
    setLoading(true); setGenerating(false); setError('');
    try {
      await session.flush();
      if (sequence.current !== request) return;
      if (session.dirty) { setError(text.closeFailed); return; }
      deactivateFile();
      const id = cachedFileId.current;
      cachedFileId.current = null;
      if (id) void removeCachedFile(id).catch(() => {});
      active.current = null; session.dispose();
      URL.revokeObjectURL(previewRef.current); previewRef.current = '';
      setPreviewUrl(''); setFileName(''); setReading(null); setSelectedText('');
      setHighlightCard(null); setRestored(false); setCacheWarning(''); setRestoreFailed(false);
    } catch { setError(text.closeCacheFailed); }
    finally { if (sequence.current === request) setLoading(false); }
  }
  async function generateQuestions() {
    const session = active.current;
    if (!session || !selectedText || generating || loading) return;
    const request = sequence.current;
    const sourceText = selectedText; const page = currentPage; const top = selectionTop;
    setGenerating(true); setError('');
    try {
      const response = await fetch('/api/reading/questions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sourceText, count: 3, difficulty: 'deep' }),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.questions) || !data.questions.length) throw new Error('generation failed');
      if (sequence.current !== request || active.current !== session) return;
      const next: ReadingCard[] = data.questions.map((item: { question: string; referenceAnswer: string }, offset: number) => ({
        id: crypto.randomUUID(), createdAt: new Date().toISOString(), question: item.question,
        referenceAnswer: item.referenceAnswer || text.noReference, sourceText, page, top: top + offset * 30,
        answer: '', submitted: false, showReference: false, favorite: true, closed: false,
      }));
      session.update({ ...session.document.state, cards: [...session.document.state.cards, ...next] }, true);
    } catch { if (sequence.current === request) setError(text.generateFailed); }
    finally { if (sequence.current === request) setGenerating(false); }
  }
  function updateCard(id: string, update: Partial<ReadingCard>, immediate = false) {
    const session = active.current;
    if (session) session.update({ ...session.document.state, cards: session.document.state.cards.map(card => card.id === id ? { ...card, ...update } : card) }, immediate);
  }
  function markerClick(index: number) {
    const card = active.current?.document.state.cards[index];
    if (!card) return;
    updateCard(card.id, { closed: !card.closed }, true);
    if (card.closed) {
      setHighlightCard(card.id);
      window.setTimeout(() => setHighlightCard(current => current === card.id ? null : current), 1000);
      requestAnimationFrame(() => document.getElementById(`question-card-${card.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }
  const input = () => <input data-testid="reading-file" type="file" accept=".pdf,.epub" disabled={loading}
    onChange={event => { void upload(event.target.files?.[0]); event.target.value = ''; }} />;
  return <main className="simple-reader">
    <header className="simple-header">
      <div className="simple-brand"><span><BookOpen size={17}/></span>{text.brand}</div>
      <div className="page-indicator">{text.page.replace('{page}', String(currentPage))} · {selectedText ? text.selected.replace('{count}', String(selectedText.length)) : text.selectHint}</div>
      <label className="upload-button"><FileUp size={15}/>{fileName ? text.changeFile : text.upload}{input()}</label>
    </header>
    <div className="reader-columns">
      <section className="pdf-pane">
        {previewUrl && reading ? <PdfViewer key={reading.document.id} src={previewUrl} currentPage={currentPage} scale={scale}
          onScaleChange={onScaleChange} onPageChange={onPageChange}
          onTextSelect={(value, page, top) => { setSelectedText(value); onPageChange(page); setSelectionTop(top); }}
          markers={cards.map((card, index) => ({ page: card.page, index, top: card.top, active: card.favorite, open: card.favorite && !card.closed }))}
          onMarkerClick={markerClick}/>
          : <div className="pdf-empty"><FileUp size={30}/><strong>{text.emptyTitle}</strong><span>{text.emptyHint}</span><label className="empty-upload">{text.chooseFile}{input()}</label></div>}
      </section>
      <aside className="qa-pane">
        <div className="qa-heading"><span>{text.questions}</span><small>{loading ? text.loading : fileName || text.firstUpload}</small></div>
        {reading && <div className="reading-file-actions"><button type="button" data-testid="close-reading-file" disabled={loading} onClick={() => void closeFile()}><X size={14}/>{text.closeFile}</button></div>}
        {error && <p role="alert">{error}</p>}
        {cacheWarning && <p role="status">{cacheWarning}</p>}
        {restoreFailed && !loading && <button type="button" className="reference-button" onClick={() => void restoreFile()}>{text.retryRestore}</button>}
        {reading && <div className="reading-save-state" data-testid="reading-save-state" data-status={reading.status} data-document-id={reading.document.id}>
          <p role={reading.status === 'error' || reading.status === 'conflict' ? 'alert' : 'status'}>{text[reading.status]}</p>
          {reading.status === 'error' && <button onClick={() => void active.current?.flush()}>{text.retry}</button>}
          {reading.status === 'conflict' && <button onClick={() => void active.current?.reloadRemote().catch(() => setError(text.error))}>{text.reload}</button>}
          {!reading.localBackupAvailable && <p role="alert">{text.cacheUnavailable}</p>}
          <small>{text[scope]}</small>{restored && <small>{text.restored}</small>}
        </div>}
        {loading && <div className="loading-line"><LoaderCircle size={15}/>{text.loading}</div>}
        {!loading && !selectedText && !cards.length && <div className="selection-empty"><Sparkles size={20}/><p>{text.selectionHint}</p></div>}
        {selectedText && <><div className="selected-quote">“{selectedText.slice(0,260)}{selectedText.length > 260 ? '…' : ''}”</div><button className="ask-button" disabled={generating || loading || reading?.status === 'conflict'} onClick={generateQuestions}><Sparkles size={15}/>{generating ? text.generating : text.generate}</button></>}
        {cards.map(card => card.closed ? null : <article data-testid="reading-card" data-card-id={card.id} className={`qa-card${highlightCard === card.id ? ' card-opening' : ''}`} id={`question-card-${card.id}`} key={card.id}>
          <div className="qa-card-header"><h2>{card.question}</h2><button className="close-card" aria-label={text.close} disabled={loading} onClick={() => updateCard(card.id, { closed: true }, true)}>×</button></div>
          <textarea className="card-answer" aria-label={text.answerPlaceholder} disabled={loading || card.submitted} value={card.answer} onChange={event => updateCard(card.id, { answer: event.target.value })} onBlur={() => void active.current?.flush()} placeholder={text.answerPlaceholder}/>
          <div className="card-actions">
            <button className="answer-button icon-action" aria-label={card.submitted ? text.submitted : text.submit} disabled={loading || !card.answer.trim() || card.submitted} onClick={() => updateCard(card.id, { submitted: true }, true)}><Check size={16}/></button>
            <button className="reference-button icon-action" disabled={loading} aria-label={card.showReference ? text.hideReference : text.showReference} onClick={() => updateCard(card.id, { showReference: !card.showReference }, true)}><Eye size={16} fill={card.showReference ? 'currentColor' : 'none'}/></button>
            <button className="reference-button" disabled={loading} aria-label={card.favorite ? text.unfavorite : text.favorite} onClick={() => updateCard(card.id, { favorite: !card.favorite }, true)}><Heart size={15} fill={card.favorite ? 'currentColor' : 'none'}/></button>
          </div>
          {card.showReference && <div className="card-reference"><div className="reference-label">{text.reference}</div><p>{card.referenceAnswer}</p><button className="source-marker" onClick={() => onPageChange(card.page)}><MapPin size={13}/>{text.sourcePage.replace('{page}', String(card.page))}</button></div>}
        </article>)}
      </aside>
    </div>
  </main>;
}
