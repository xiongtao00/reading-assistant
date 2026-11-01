"use client";
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Check, Cloud, Eye, FileUp, FolderOpen, Globe, Heart, LoaderCircle, MapPin, RotateCw, Settings, Share2, Square, Sparkles, X } from "lucide-react";
import { PdfViewer } from "./pdf-viewer";
import { useTranslation } from "./translation";
import { ReadingWorkspace, emptyWorkspace, type ReadingFileView, type ReadingPendingTab } from "@libs/reading/workspace";
import { readingFileAccept, type ReadingCard } from "@libs/reading/session";

import { completeWebUrl } from "@libs/reading/web-url";

import { AnswerInput } from "./answer-input";
import type { ReadingSyncMode } from '@libs/reading/preferences';
import { readingBackupMaxBytes } from '@libs/reading/backup';
import { getReadingPlatform, subscribeReadingPlatform } from '@libs/reading/platform';
import { readerShortcut } from './reader-shortcuts';
import { nativeReadingSessionReady } from '@libs/reading/native-credential';
import { SelectionMenu } from "./selection-menu";
import { RelocationNote } from './relocation-note';
import type { SourceHighlight, SourceRange } from "@libs/reading/source-highlight";
const ReadingMarkdown = lazy(() => import("./reading-markdown").then(module => ({ default: module.ReadingMarkdown })));
const ManualQuestionCard = lazy(() => import("./manual-question-card").then(module => ({ default: module.ManualQuestionCard })));

const TextViewer = lazy(() => import("./text-viewer").then(module => ({ default: module.TextViewer })));
const VersionReview = lazy(() => import('./version-review').then(module => ({ default: module.VersionReview })));
const CloudLibrary = lazy(() => import('./cloud-library').then(module => ({ default: module.CloudLibrary })));

export function ReadingWorkspaceView({ accountId, sessionPending = false, showHeader = true, toolbarActions, toolbarLogo }: { accountId?: string; sessionPending?: boolean; showHeader?: boolean; toolbarActions?: ReactNode; toolbarLogo?: ReactNode }) {
  const { t } = useTranslation(); const text = t.readingRecord;
  const manager = useRef<ReadingWorkspace | null>(null);
  const [webUrl, setWebUrl] = useState('');
  const [cloudLibraryOpen, setCloudLibraryOpen] = useState(false);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const [defaultSyncMode, setDefaultSyncMode] = useState<ReadingSyncMode>('local');
  const [settingsError, setSettingsError] = useState(false);
  const [shareError, setShareError] = useState(false);
  const [backupStatus, setBackupStatus] = useState<'backupExported' | 'backupRestored' | 'backupFailed' | null>(null);
  const [versionError, setVersionError] = useState(false);
  const versionDialog = useRef<HTMLDialogElement>(null);
  const [webOptionsId, setWebOptionsId] = useState<string | null>(null);
  const [preserveWebHistory, setPreserveWebHistory] = useState(false);
  const webOptionsDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (webOptionsId && !webOptionsDialog.current?.open) webOptionsDialog.current?.showModal(); }, [webOptionsId]);
  async function openWeb(url: string, documentId?: string) {
    url = completeWebUrl(url);
    const controller = manager.current;
    if (!controller || workspace.busy) return;
    if (!documentId) {
      const existing = workspace.files.filter(item => item.web && (item.web.sourceUrl === url || item.web.finalUrl === url)).sort((a, b) => b.web!.fetchedAt.localeCompare(a.web!.fetchedAt))[0];
      if (existing) { controller.select(existing.id); return; }
    }
    await controller.openWeb(url, documentId, preserveWebHistory);
  }
  const webDialog = useRef<HTMLDialogElement>(null);
  function openWebDialog() { setWebUrl(''); webDialog.current?.showModal(); }
  const [workspace, setWorkspace] = useState(emptyWorkspace);
  const [pageRequest, setPageRequest] = useState<{ documentId: string; page: number; request: number; sources?: SourceHighlight[] } | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<{ x: number; y: number; fileId: string } | null>(null);
  const pointer = useRef({ x: 0, y: 0, time: 0 });
  const dismissSelection = useCallback(() => setSelectionMenu(null), []);
  const [highlightCard, setHighlightCard] = useState<string | null>(null);
  const file = workspace.files.find(item => item.id === workspace.activeId);
  const pending = workspace.pendingTabs.find(item => item.id === workspace.activeId);
  const tabs: { id: string; name: string; file?: ReadingFileView; pending?: ReadingPendingTab }[] = [...workspace.files.map(file => ({ id: file.id, name: file.name, file })), ...workspace.pendingTabs.map(pending => ({ id: pending.id, name: pending.name, pending }))];
  const canSelect = !workspace.busy || !!workspace.refreshingId || workspace.pendingTabs.some(item => item.status === 'loading');
  const optionsFile = workspace.files.find(item => item.id === webOptionsId);
  const reading = file?.reading;
  const isPdf = reading?.document.format === 'pdf';
  const previewUrl = file?.url || '';
  const selectedText = file?.selectedText || '', generating = file?.generating || false;
  const cards = reading?.document.state.cards || [];
  const currentPage = reading?.document.state.currentPage || 1, scale = reading?.document.state.scale || 1.25;
  const loading = workspace.busy, restoreFailed = workspace.restoreFailed;
  const errorCode = workspace.error || file?.loadError || pending?.error;
  const error = errorCode ? text[errorCode] : '';
  const fileId = file?.id;
  const versionUpdate = file?.versionUpdate;
  useEffect(() => {
    if (versionUpdate) {
      setVersionError(false);
      versionDialog.current?.showModal();
    } else versionDialog.current?.close();
  }, [versionUpdate]);
  useEffect(() => { setBackupStatus(null); }, [fileId]);
  useEffect(() => { setSelectionMenu(null); }, [fileId, loading]);
  function selectText(value: string, page: number, top: number, ranges?: SourceRange[]) {
    if (!fileId) return;
    manager.current?.selection(value, page, top, fileId, ranges);
    const selection = window.getSelection(), rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
    if (!value.trim() || !rect) return;
    setSelectionMenu({ fileId, x: Date.now() - pointer.current.time < 500 && pointer.current.x ? pointer.current.x : rect.right, y: Date.now() - pointer.current.time < 500 && pointer.current.y ? pointer.current.y : rect.bottom });
  }
  const questionHighlights = cards.filter(card => card.favorite).flatMap(card => (card.sourceRanges?.length ? card.sourceRanges : [{ page: card.page, text: card.sourceText }]).map(source => ({ ...source, mode: card.mode })));
  const manualMarks = reading?.document.state.marks || [];
  const markHighlights = manualMarks.flatMap(mark => mark.sourceRanges?.length ? mark.sourceRanges : [{ page: mark.page, text: mark.sourceText }]);
  const selectionMarked = manualMarks.some(mark => mark.page === file?.selectionPage && mark.sourceText === selectedText && JSON.stringify(mark.sourceRanges) === JSON.stringify(file?.selectedRanges));
  const onPageChange = useCallback((page: number) => { if (fileId) manager.current?.updateState({ currentPage: page }, false, fileId); }, [fileId]);
  const onScaleChange = useCallback((value: number) => { if (fileId) manager.current?.updateState({ scale: value }, false, fileId); }, [fileId]);
  useEffect(() => {
    const command = (action: 'open' | 'openWeb' | 'zoomIn' | 'zoomOut' | 'zoomReset') => {
      if (loading || sessionPending || document.querySelector('dialog[open]')) return;
      if (action === 'open') void manager.current?.openPlatformFile().catch(() => setShareError(true));
      else if (action === 'openWeb') { setWebUrl(''); webDialog.current?.showModal(); }
      else if (fileId) onScaleChange(action === 'zoomReset' ? 1.25 : Math.min(2.5, Math.max(.75, scale + (action === 'zoomIn' ? .125 : -.125))));
    };
    const stopCommands = getReadingPlatform().onCommand?.(command);
    const handle = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const editing = !!target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]');
      const action = readerShortcut(event, editing);
      if (!action || loading || sessionPending || document.querySelector('dialog[open]')) return;
      if (action.startsWith('zoom') && !fileId) return;
      event.preventDefault();
      command(action);
    };
    window.addEventListener('keydown', handle);
    return () => { stopCommands?.(); window.removeEventListener('keydown', handle); };
  }, [loading, sessionPending, fileId, scale, onScaleChange]);
  useEffect(() => {
    if (sessionPending) return;
    setWorkspace(emptyWorkspace());
    const controller = new ReadingWorkspace(setWorkspace, { localGuest: !accountId, accountId }); manager.current = controller;
    settingsDialog.current?.close(); setSettingsError(false); setBackupStatus(null); setDefaultSyncMode(controller.defaultSyncMode);
    let cancelled = false;
    let incoming = controller.restore();
    // Preserve restoration order and serialize imports arriving from the host.
    const enqueue = (operation: () => Promise<void>) => {
      incoming = incoming.catch(() => {}).then(async () => {
        if (!cancelled) await operation();
      }).catch(() => { if (!cancelled) setShareError(true); });
    };
    let stopLink: (() => void) | undefined;
    let stopFile: (() => void) | undefined;
    const stopPlatform = subscribeReadingPlatform(platform => {
      stopLink?.(); stopFile?.();
      stopLink = platform.onSharedLink?.(url => enqueue(() => controller.openWeb(url)));
      stopFile = platform.onSharedFile?.(file => enqueue(() => controller.open([new File([file.bytes], file.name, { type: file.type })])));
    });
    const flush = () => { void controller.flushAll(); };
    const leave = (event: BeforeUnloadEvent) => {
      if (controller.dirty) { flush(); event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('pagehide', flush); window.addEventListener('online', flush); window.addEventListener(nativeReadingSessionReady, flush); window.addEventListener('beforeunload', leave);
    return () => {
      cancelled = true;
      stopPlatform(); stopLink?.(); stopFile?.();
      controller.dispose();
      window.removeEventListener('pagehide', flush); window.removeEventListener('online', flush); window.removeEventListener(nativeReadingSessionReady, flush); window.removeEventListener('beforeunload', leave);
    };
  }, [accountId, sessionPending]);
  function locateCard(card: ReadingCard) {
    if (!fileId) return;
    const sources = card.sourceRanges?.length ? card.sourceRanges : [{ page: card.page, text: card.sourceText }];
    const page = sources[0].page;
    manager.current?.updateState({ currentPage: page }, false, fileId);
    setPageRequest(previous => ({ documentId: fileId, page, sources, request: (previous?.request || 0) + 1 }));
  }
  function updateCard(id: string, update: Partial<ReadingCard>, immediate = false) { manager.current?.updateCard(id, update, immediate); }
  function markerClick(index: number) {
    const card = cards[index]; if (!card) return;
    updateCard(card.id, { closed: !card.closed }, true);
    if (card.closed) {
      setHighlightCard(card.id);
      window.setTimeout(() => setHighlightCard(current => current === card.id ? null : current), 1000);
      requestAnimationFrame(() => document.getElementById(`question-card-${card.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }
  const input = () => <input aria-label={text.addFiles} data-testid="reading-file" type="file" accept={readingFileAccept} multiple disabled={loading || sessionPending}
    onChange={event => { void manager.current?.open(Array.from(event.target.files || [])); event.target.value = ''; }} />;
  const folderInput = () => <input aria-label={text.openFolder} data-testid="reading-folder" type="file" multiple {...{ webkitdirectory: '' }} disabled={loading || sessionPending}
    onChange={event => { void manager.current?.openFolder(Array.from(event.target.files || [])); event.target.value = ''; }} />;
  return <Suspense fallback={null}><main onMouseUpCapture={event => { pointer.current = { x: event.clientX, y: event.clientY, time: Date.now() }; }} className="simple-reader reading-workspace" data-format={reading?.document.format}>
    {selectionMenu && selectionMenu.fileId === fileId && !loading && <SelectionMenu point={selectionMenu} marked={selectionMarked} busy={!!generating || !!file?.answeringId || reading?.status === 'conflict'} dismiss={dismissSelection} action={value => {
      dismissSelection();
      if (value === 'mark') manager.current?.toggleMark();
      else if (value === 'ask') manager.current?.createAskCard();
      else void manager.current?.generate(text.noReference);
      window.getSelection()?.removeAllRanges();
    }}/>}
    {showHeader && <header className="simple-header">
      <div className="simple-brand"><span><BookOpen size={17}/></span>{text.brand}</div>
      <button type="button" className="upload-button reading-icon-action" aria-label={text.cloudLibrary} title={text.cloudLibrary} disabled={loading} onClick={() => setCloudLibraryOpen(true)}><Cloud size={16}/></button>
      {file && <button type="button" className="upload-button reading-icon-action" aria-label={text.shareFile} title={text.shareFile} disabled={loading} onClick={() => { setShareError(false); void manager.current?.shareActiveFile().catch(() => setShareError(true)); }}><Share2 size={16}/></button>}
      {accountId && <button type="button" className="upload-button reading-icon-action" aria-label={text.readingSettings} title={text.readingSettings} onClick={() => settingsDialog.current?.showModal()}><Settings size={16}/></button>}
      <div className="page-indicator">{(isPdf || !file ? text.page : text.paragraph).replace('{page}', String(currentPage))} · {selectedText ? text.selected.replace('{count}', String(selectedText.length)) : text.selectHint}</div>
    </header>}
    {shareError && <p className="reading-load-error" role="alert">{text.shareFailed}</p>}
    {cloudLibraryOpen && <CloudLibrary onClose={() => setCloudLibraryOpen(false)} onTrash={id => { void manager.current?.setSyncMode('local', id); }} onOpen={id => { setCloudLibraryOpen(false); void manager.current?.openCloudDocument(id); }}/>}
    <dialog className="reading-web-dialog" ref={settingsDialog} aria-labelledby="reading-settings-title">
      <div><h2 id="reading-settings-title">{text.readingSettings}</h2>
        <label htmlFor="reading-default-sync">{text.defaultFileSync}</label>
        <select id="reading-default-sync" value={defaultSyncMode} disabled={!accountId} onChange={event => {
          try { const mode = event.target.value as ReadingSyncMode; manager.current?.setDefaultSyncMode(mode); setDefaultSyncMode(mode); setSettingsError(false); }
          catch { setSettingsError(true); }
        }}><option value="local">{text.syncLocal}</option><option value="progress">{text.syncProgress}</option><option value="full">{text.syncFull}</option></select>
        <p>{text.defaultFileSyncHint}</p>
        {settingsError && <p role="alert">{text.cacheUnavailable}</p>}
        {file?.scope === 'account' && <div>
          {!file.web && <>
            <p>{text.fileVersionHint}</p>
            <label>{text.importFileVersion}<input aria-label={text.importFileVersion} type="file" accept={readingFileAccept} disabled={loading || reading?.status === 'conflict'} onChange={async event => {
              const replacement = event.target.files?.[0]; event.target.value = ''; if (!replacement) return;
              const controller = manager.current;
              setVersionError(false);
              try { await controller?.prepareFileVersion(replacement, file.id); if (controller === manager.current) settingsDialog.current?.close(); }
              catch { if (controller === manager.current) setVersionError(true); }
            }}/></label>
            {reading?.document.state.identity && <p className="reading-version-identity">{text.fileVersionIdentity.replace('{documentId}', reading.document.state.identity.documentId).replace('{contentVersionId}', reading.document.state.identity.contentVersionId)}</p>}
            {versionError && <p role="alert">{text.fileVersionFailed}</p>}
          </>}
          <p>{text.readingBackupHint}</p>
          <button type="button" disabled={loading} onClick={() => {
            try {
              const backup = manager.current!.exportActiveBackup();
              const url = URL.createObjectURL(new Blob([backup], { type: 'application/json' }));
              const link = document.createElement('a'); link.href = url; link.download = `${file.name}.reading-backup.json`;
              document.body.append(link); link.click(); link.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000); setBackupStatus('backupExported');
            } catch { setBackupStatus('backupFailed'); }
          }}>{text.exportReadingBackup}</button>
          <label>{text.restoreReadingBackup}<input aria-label={text.restoreReadingBackup} type="file" accept="application/json,.json" disabled={loading} onChange={async event => {
            const backup = event.target.files?.[0]; event.target.value = ''; if (!backup) return;
            const controller = manager.current;
            try {
              if (backup.size > readingBackupMaxBytes) throw new Error('backup_too_large');
              const contents = await backup.text();
              if (controller !== manager.current) return;
              controller!.restoreActiveBackup(contents, file.id); setBackupStatus('backupRestored');
            } catch { setBackupStatus('backupFailed'); }
          }}/></label>
          {backupStatus && <p role={backupStatus === 'backupFailed' ? 'alert' : 'status'}>{text[backupStatus]}</p>}
        </div>}
        <button type="button" onClick={() => settingsDialog.current?.close()}>{text.settingsDone}</button>
      </div>
    </dialog>
    <dialog className="reading-web-dialog reading-version-dialog" ref={versionDialog} aria-labelledby="reading-version-title" onCancel={() => manager.current?.cancelFileVersion(fileId)}>
      {versionUpdate && <Suspense fallback={<h2 id="reading-version-title">{text.fileVersionPreview}</h2>}><VersionReview key={versionUpdate.id} update={versionUpdate} loading={loading} error={versionError} onCancel={() => manager.current?.cancelFileVersion(fileId)} onConfirm={async (selected, manual) => {
        const controller = manager.current;
        try { await controller?.confirmFileVersion(selected, fileId, manual); }
        catch { if (controller === manager.current) setVersionError(true); }
      }}/></Suspense>}
    </dialog>
    <dialog className="reading-web-dialog" ref={webDialog} aria-labelledby="reading-web-dialog-title">
      <form onSubmit={event => { event.preventDefault();
        const input = event.currentTarget.querySelector('input')!;
        const url = completeWebUrl(webUrl);
        try { if (/\s/.test(url) || !['http:', 'https:'].includes(new URL(url).protocol)) throw new Error(); }
        catch { input.setCustomValidity(text.invalidUrl); input.reportValidity(); return; }
        webDialog.current?.close(); void openWeb(url); }}>
        <h2 id="reading-web-dialog-title">{text.openWeb}</h2>
        <label htmlFor="reading-url">{text.webUrl}</label>
        <input id="reading-url" data-testid="reading-url" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required maxLength={4096} placeholder={text.webUrlPlaceholder} value={webUrl} onChange={event => { event.target.setCustomValidity(''); setWebUrl(event.target.value); }}/>
        <div className="reading-web-dialog-actions"><button type="button" onClick={() => webDialog.current?.close()}>{t.actions.cancel}</button><button type="submit" disabled={!webUrl.trim()}>{t.actions.confirm}</button></div>
      </form>
    </dialog>
    <dialog className="reading-web-options" ref={webOptionsDialog} aria-labelledby="reading-web-options-title" onClose={() => setWebOptionsId(null)}>{optionsFile?.web && <div className="reading-web-source" data-testid="reading-web-source">
      <h2 id="reading-web-options-title">{text.webOptions}</h2>
      <a href={optionsFile.web.finalUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{text.webOriginal}</a>
      <span title={optionsFile.web.sourceUrl}>{optionsFile.web.sourceUrl}</span>
      <time dateTime={optionsFile.web.fetchedAt}>{text.webSnapshotTime.replace('{time}', new Date(optionsFile.web.fetchedAt).toLocaleString())}</time>
      <label><input type="checkbox" checked={preserveWebHistory} onChange={event => setPreserveWebHistory(event.target.checked)} /> {text.webHistoryOptIn}</label>
      <button type="button" disabled={loading} onClick={() => { webOptionsDialog.current?.close(); void openWeb(optionsFile.web!.sourceUrl, optionsFile.id); }}>{text.refetchWeb}</button>
      <label>{text.webVersions}<select data-testid="reading-web-versions" disabled={loading} value={optionsFile.id} onChange={event => { webOptionsDialog.current?.close(); void manager.current?.openWebVersion(event.target.value); }}>
        {optionsFile.web.versions.map((version, index, versions) => <option key={version.id} value={version.id}>{text.webVersion.replace('{number}', String(versions.length - index))} · {new Date(version.fetchedAt).toLocaleString()}</option>)}
      </select></label>
      {optionsFile.web.unchanged && <span role="status">{text.webUnchanged}</span>}
    <button type="button" onClick={() => webOptionsDialog.current?.close()}>{t.actions.cancel}</button>
    </div>}</dialog>
    {(tabs.length > 0 || toolbarActions) && <div className="reading-file-bar">
      {toolbarLogo && <div className="reading-toolbar-logo">{toolbarLogo}</div>}
      <div className="reading-tabs" role="tablist" aria-label={text.openFiles}>
        {tabs.map((tab, index) => {
          const item = tab.file, pending = tab.pending;
          const refreshing = workspace.refreshingId === tab.id, opening = pending?.status === 'loading';
          const description = pending ? pending.error ? text[pending.error] : pending.status === 'loading' ? text.loadingDocument : text.loadCancelled : item!.error ? text[item!.error] : item!.generating ? text.generating : text[item!.reading.status];
          return <div className={`reading-tab${tab.id === workspace.activeId ? ' is-active' : ''}`} key={tab.id} onContextMenu={event => { if (item?.web && !loading) { event.preventDefault(); setWebOptionsId(tab.id); } }}>
            {(item?.web || opening) && <button type="button" className="reading-tab-refresh" data-testid="reading-tab-refresh" disabled={loading && !refreshing && !opening} aria-label={refreshing || opening ? text.stopLoading : text.refetchWebNamed.replace('{name}', tab.name)} title={refreshing || opening ? text.stopLoading : text.refetchWebHint} onClick={() => refreshing || opening ? manager.current?.cancelLoad(tab.id) : void openWeb(item!.web!.sourceUrl, tab.id)}>{refreshing || opening ? <Square size={11}/> : <RotateCw size={12}/>}</button>}
            <button type="button" role="tab" id={`reading-tab-${tab.id}`} aria-controls={`reading-panel-${tab.id}`} aria-busy={opening || refreshing} aria-label={tab.name} aria-description={description} aria-selected={tab.id === workspace.activeId} tabIndex={tab.id === workspace.activeId ? 0 : -1} disabled={!canSelect} onClick={() => manager.current?.select(tab.id)} onKeyDown={event => {
              if (item?.web && !loading && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) { event.preventDefault(); setWebOptionsId(tab.id); return; }
              const count = tabs.length;
              const next = event.key === 'ArrowRight' ? (index + 1) % count : event.key === 'ArrowLeft' ? (index + count - 1) % count : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : -1;
              if (next < 0) return;
              event.preventDefault(); const target = tabs[next]; manager.current?.select(target.id);
              requestAnimationFrame(() => document.getElementById(`reading-tab-${target.id}`)?.focus());
            }} title={tab.name}>
              <span className="reading-tab-name">{tab.name}</span>
              {item?.reading.document.state.identity && workspace.files.filter(candidate => candidate.reading.document.state.identity?.documentId === item.reading.document.state.identity?.documentId).length > 1 && <small aria-hidden="true" title={item.reading.document.state.identity.contentVersionId}>{item.reading.document.state.identity.contentVersionId.slice(0, 8)}</small>}
              {opening || refreshing || item?.generating ? <LoaderCircle size={12} className="reading-tab-spinner" aria-label={item?.generating ? text.generating : text.loadingDocument}/> : (pending?.error || pending?.status === 'cancelled' || item?.loadError || item?.error || (item && item.reading.status !== 'saved')) && <span className="reading-tab-status" data-status={pending?.error || item?.loadError || item?.error ? 'error' : item?.reading.status}>{'●'}</span>}
            </button>
            <button type="button" className="reading-tab-close" disabled={loading && !pending} aria-label={text.closeFileNamed.replace('{name}', tab.name)} onClick={() => void manager.current?.close(tab.id)}><X size={12}/></button>
          </div>;
        })}
      </div>
      <div className="reading-toolbar-actions">
      <label className="upload-button reading-add-files reading-icon-action" aria-label={text.addFiles} title={text.addFiles}><FileUp size={16}/>{input()}</label>
      {!toolbarActions && <button type="button" className="upload-button reading-add-files reading-icon-action" disabled={loading} aria-label={text.systemFilePicker} title={text.systemFilePicker} onClick={() => void manager.current?.openPlatformFile()}><FolderOpen size={16}/></button>}
      <button type="button" className="upload-button reading-add-files reading-icon-action" disabled={loading} aria-label={text.openWeb} title={text.openWeb} onClick={openWebDialog}><Globe size={16}/></button>
      {toolbarActions ? <label className="upload-button reading-add-files reading-icon-action" aria-label={text.openMarkdown} title={text.openMarkdown}><span aria-hidden="true">MD</span><input type="file" accept=".md,.markdown,text/markdown" multiple disabled={loading || sessionPending} onChange={event => { void manager.current?.open(Array.from(event.target.files || [])); event.target.value = ''; }}/></label> : <label className="upload-button reading-add-files reading-icon-action" aria-label={text.openFolder} title={text.openFolder}><FolderOpen size={16}/>{folderInput()}</label>}
      {toolbarActions}
      </div>
    </div>}
    <div className="reader-columns" role={workspace.activeId ? 'tabpanel' : undefined} id={workspace.activeId ? `reading-panel-${workspace.activeId}` : undefined} aria-labelledby={workspace.activeId ? `reading-tab-${workspace.activeId}` : undefined}>
      <section className="pdf-pane">
        {file?.cacheWarning && <p className="reading-cache-warning" role="status">{text.fileCacheFailed}</p>}
        {restoreFailed && !loading && <button type="button" className="reference-button" onClick={() => void manager.current?.restore()}>{text.retryRestore}</button>}
        {pending ? <div className="reading-load-panel" data-testid="reading-load-panel" data-state={pending.status}><strong>{pending.name}</strong>
          {pending.status === 'loading' ? <><LoaderCircle size={24} className="reading-tab-spinner"/><p role="status">{text.loadingDocument}</p><button type="button" onClick={() => manager.current?.cancelLoad(pending.id)}>{text.stopLoading}</button></> : <><FileUp size={26}/><p role={pending.error ? 'alert' : 'status'}>{pending.error ? text[pending.error] : text.loadCancelled}</p><button type="button" disabled={loading} onClick={() => void manager.current?.retryLoad(pending.id)}>{text.retryLoad}</button></>}
        </div> : <>{error && <div className="reading-load-error" data-testid="reading-load-error"><p role="alert">{error}</p>{file?.web && <button type="button" disabled={loading} onClick={() => void openWeb(file.web!.sourceUrl, file.id)}>{text.refetchWeb}</button>}</div>}
        {previewUrl && reading ? isPdf ? <PdfViewer marks={markHighlights} highlights={questionHighlights} key={reading.document.id} src={previewUrl} currentPage={currentPage} scale={scale} pageRequest={pageRequest && pageRequest.documentId === fileId ? pageRequest : undefined}
          onScaleChange={onScaleChange} onPageChange={onPageChange}
          onTextSelect={selectText}
          markers={cards.map((card, index) => ({ source: card.sourceRanges?.[0] || { page: card.page, text: card.sourceText }, mode: card.mode, page: card.page, index, top: card.top, active: card.favorite, open: card.favorite && !card.closed }))}
          onMarkerClick={markerClick}/> : file?.content ? <TextViewer marks={markHighlights} documentId={reading.document.id} highlights={questionHighlights} key={reading.document.id} onOpenLink={file.web ? url => { void openWeb(url); } : undefined} content={file.content} currentPage={currentPage} scale={scale}
            pageRequest={pageRequest && pageRequest.documentId === fileId ? pageRequest : undefined} onScaleChange={onScaleChange} onPageChange={onPageChange}
            onTextSelect={selectText}
            markers={cards.map((card, index) => ({ source: card.sourceRanges?.[0] || { page: card.page, text: card.sourceText }, mode: card.mode, page: card.page, index, active: card.favorite, open: !card.closed }))} onMarkerClick={markerClick}/> : null
          : <div className="pdf-empty"><FileUp size={30}/><strong>{text.emptyTitle}</strong><span>{text.emptyHint}</span><div className="reading-empty-actions"><label className="empty-upload reading-icon-action" aria-label={text.addFiles} title={text.addFiles}><FileUp size={16}/>{input()}</label><button type="button" className="empty-upload reading-icon-action" disabled={loading} aria-label={text.systemFilePicker} title={text.systemFilePicker} onClick={() => void manager.current?.openPlatformFile()}><FolderOpen size={16}/></button><button type="button" className="empty-upload reading-icon-action" disabled={loading} aria-label={text.openWeb} title={text.openWeb} onClick={openWebDialog}><Globe size={16}/></button><label className="empty-upload reading-icon-action" aria-label={text.openFolder} title={text.openFolder}><FolderOpen size={16}/>{folderInput()}</label></div></div>}</>}
      </section>
      <aside className="qa-pane">
        <div className="qa-heading"><span>{text.questions}</span></div>
        {generating && <p role="status">{text.generating}</p>}
        {file?.error && <p role="alert">{text[file.error]}</p>}


        {reading && <div className="reading-save-state" hidden={file?.scope !== 'account' && reading.status !== 'error' && reading.status !== 'conflict' && reading.status !== 'loginRequired' && reading.status !== 'local' && reading.localBackupAvailable} data-testid="reading-save-state" data-status={reading.status} data-document-id={reading.document.id}>
          {file?.scope === 'account' && <label><span>{text.syncMode}</span><select value={reading.document.state.syncMode || 'local'} onChange={event => void manager.current?.setSyncMode(event.target.value as 'local' | 'progress' | 'full')}><option value="local">{text.syncLocal}</option><option value="progress">{text.syncProgress}</option><option value="full">{text.syncFull}</option></select></label>}
          {file?.associationCandidate && <div role="alert"><p>{text.associationRequired}</p><button type="button" onClick={() => void manager.current?.confirmAssociation(file.id)}>{text.confirmAssociation}</button></div>}
          {(reading.status === 'error' || reading.status === 'conflict' || reading.status === 'loginRequired') && <p role="alert">{text[reading.status]}</p>}
          {reading.status === 'local' && <p role="status">{text.localOnly}</p>}
          {reading.cloudUnavailable && <p role="status">{text.cloudUnavailableLocal}</p>}
          {reading.status === 'error' && <button onClick={() => void manager.current?.retrySave()}>{text.retry}</button>}
          {reading.status === 'conflict' && <>
            <p>{text.combineConflictHint}</p>
            <button onClick={() => void manager.current?.combineRemote()}>{text.combineConflict}</button>
            <button onClick={() => void manager.current?.reloadRemote()}>{text.reload}</button>
          </>}
          {!reading.localBackupAvailable && <p role="alert">{text.cacheUnavailable}</p>}
        </div>}
        {!selectedText && !cards.length && <div className="selection-empty"><Sparkles size={20}/><p>{text.selectionHint}</p></div>}

        {cards.map(card => card.closed ? null : card.mode === 'ask' ? <ManualQuestionCard key={card.id} card={card} active={highlightCard === card.id} busy={loading || file?.answeringId === card.id} error={file?.answerError?.cardId === card.id ? text[file.answerError.code] : undefined} onChange={question => updateCard(card.id, { question })} onBlur={() => void manager.current?.retrySave()} onSubmit={() => void manager.current?.answerCard(card.id)} onClose={() => updateCard(card.id, { closed: true }, true)} onFavorite={() => updateCard(card.id, { favorite: !card.favorite }, true)} onSource={() => locateCard(card)}/> : <article data-testid="reading-card" data-card-id={card.id} className={`qa-card quiz-question-card${highlightCard === card.id ? ' card-opening' : ''}`} id={`question-card-${card.id}`} key={card.id}>
          <div className="qa-card-header"><div className="quiz-question-bubble"><h2>{text.questionPrefix}{card.question}</h2></div><button className="close-card" aria-label={text.close} disabled={loading} onClick={() => updateCard(card.id, { closed: true }, true)}>×</button></div>
          <div className="quiz-user-bubble"><AnswerInput disabled={loading || card.submitted} value={card.answer} onChange={answer => updateCard(card.id, { answer })} onBlur={() => void manager.current?.retrySave()} placeholder={text.answerPlaceholder}/></div>
          <div className="card-actions">
            <button className="reference-button icon-action" aria-label={card.submitted ? text.submitted : text.submit} disabled={loading || !card.answer.trim() || card.submitted} onClick={() => updateCard(card.id, { submitted: true }, true)}><Check size={16}/></button>
            <button className="reference-button icon-action" disabled={loading} aria-label={card.showReference ? text.hideReference : text.showReference} onClick={() => updateCard(card.id, { showReference: !card.showReference }, true)}><Eye size={16} fill={card.showReference ? 'currentColor' : 'none'}/></button>
            <button className="reference-button icon-action" disabled={loading} aria-label={card.favorite ? text.unfavorite : text.favorite} onClick={() => updateCard(card.id, { favorite: !card.favorite }, true)}><Heart size={16} fill={card.favorite ? 'currentColor' : 'none'}/></button>
            <button className="reference-button icon-action" disabled={loading} aria-label={(isPdf ? text.sourcePage : text.sourceParagraph).replace('{page}', String(card.page))} title={text.sourceText} onClick={() => locateCard(card)}><MapPin size={16}/></button>
          </div>
          {card.showReference && <div className="card-reference quiz-reference-bubble"><div className="reference-label">{text.reference}</div><ReadingMarkdown>{card.referenceAnswer}</ReadingMarkdown></div>}
          <RelocationNote source={card.relocatedFrom}/>
        </article>)}
      </aside>
    </div>
  </main></Suspense>;
}
