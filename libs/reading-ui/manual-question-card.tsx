"use client";
import { Heart, MapPin, X } from 'lucide-react';
import { ReadingMarkdown } from './reading-markdown';
import type { ReadingCard } from '@libs/reading/session';
import { useTranslation } from './translation';
import { RelocationNote } from './relocation-note';
export function ManualQuestionCard({ card, busy, error, onChange, onSubmit, onClose, onFavorite, onSource, onBlur, active }: { card: ReadingCard; busy: boolean; error?: string; onChange: (question: string) => void; onSubmit: () => void; onClose: () => void; onFavorite: () => void; onSource: () => void; onBlur: () => void; active: boolean }) {
  const { t } = useTranslation(), text = t.readingRecord;
  return <article data-testid="reading-card" data-mode="ask" data-card-id={card.id} id={`question-card-${card.id}`} className={`qa-card manual-question-card${active ? ' card-opening' : ''}`}>
    <div className="qa-card-header"><button type="button" className="close-card" disabled={busy} aria-label={text.close} onClick={onClose}><X size={16}/></button></div>
    {!card.referenceAnswer ? <form onSubmit={event => { event.preventDefault(); onSubmit(); }}>
      <textarea className="manual-question-input card-answer" aria-label={text.manualQuestion} placeholder={text.manualQuestionHint} maxLength={12000} value={card.question} disabled={busy} autoFocus={!card.question} onChange={event => onChange(event.target.value)} onBlur={onBlur}/>
      <button type="submit" className="manual-question-submit" disabled={busy || !card.question.trim()}>{busy ? text.answering : text.sendQuestion}</button>
    </form> : <div className="manual-conversation">
      <div className="manual-question-bubble" data-testid="reading-user-question" aria-label={text.manualQuestion}>{card.question}</div>
      <div className="manual-answer-bubble manual-ai-answer" data-testid="reading-ai-answer" aria-label={text.aiAnswer}>
        <ReadingMarkdown>{card.referenceAnswer}</ReadingMarkdown>
      </div>
    </div>}
    <RelocationNote source={card.relocatedFrom}/>
    {error && <p role="alert">{error}</p>}
    <div className="card-actions"><button type="button" className="reference-button icon-action" aria-label={card.favorite ? text.unfavorite : text.favorite} onClick={onFavorite}><Heart size={16} fill={card.favorite ? 'currentColor' : 'none'}/></button><button type="button" className="reference-button icon-action" aria-label={text.sourceText} onClick={onSource}><MapPin size={16}/></button></div>
  </article>;
}
