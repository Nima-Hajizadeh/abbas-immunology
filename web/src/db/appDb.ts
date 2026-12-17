import Dexie, { type EntityTable } from 'dexie';
import type {
  AnkiCardSource,
  AnnotationRecord,
  BookmarkRecord,
  FsrsCardRecord,
  HighlightColor,
  LayerId,
  QBankAttemptRecord,
  QBankQuestion,
  StudyProgressRecord,
  SyncOutboxRecord,
  UserPreferences,
  UserPrefsRecord,
} from '../types';
import { createInitialFsrsFields } from './fsrsEngine';

const LEGACY_KEYS = {
  QBANK_HISTORY: 'abbas_qbank_history_v1',
  WRONG_BANK: 'abbas_wrong_bank_v1',
  MIGRATED_FLAG: 'abbas_dexie_migrated_v1',
};

class AbbasImmunologyDb extends Dexie {
  qbank_attempts!: EntityTable<QBankAttemptRecord, 'questionId'>;
  fsrs_cards!: EntityTable<FsrsCardRecord, 'cardId'>;
  study_progress!: EntityTable<StudyProgressRecord, 'id'>;
  annotations!: EntityTable<AnnotationRecord, 'id'>;
  bookmarks!: EntityTable<BookmarkRecord, 'id'>;
  user_prefs!: EntityTable<UserPrefsRecord, 'key'>;
  sync_outbox!: EntityTable<SyncOutboxRecord, 'seq'>;

  constructor() {
    super('AbbasImmunologyDB');
    this.version(1).stores({
      qbank_attempts: 'questionId, chapterCode, type, isCorrect, inWrongBank, flagged, updatedAt',
      fsrs_cards: 'cardId, sourceType, chapterCode, due, state, updatedAt',
      study_progress: 'id, kind, chapterCode, dateKey, updatedAt',
      annotations: 'id, [chapterCode+layer], chapterCode, blockId, updatedAt',
      sync_outbox: '++seq, tableName, recordId, synced, updatedAt',
    });
    this.version(2).stores({
      qbank_attempts: 'questionId, chapterCode, type, isCorrect, inWrongBank, flagged, updatedAt',
      fsrs_cards: 'cardId, sourceType, chapterCode, due, state, updatedAt',
      study_progress: 'id, kind, chapterCode, dateKey, updatedAt',
      annotations: 'id, [chapterCode+layer], chapterCode, blockId, updatedAt',
      bookmarks: 'id, [chapterCode+layer], chapterCode, headingId, updatedAt',
      user_prefs: 'key, updatedAt',
      sync_outbox: '++seq, tableName, recordId, synced, updatedAt',
    });
  }
}

export const appDb = new AbbasImmunologyDb();

async function enqueueOutbox(
  tableName: SyncOutboxRecord['tableName'],
  recordId: string,
  op: 'put' | 'delete',
  updatedAt: string
): Promise<void> {
  await appDb.sync_outbox.add({
    tableName,
    recordId,
    op,
    updatedAt,
    synced: 0,
  });
}

/**
 * One-time safe migration from legacy localStorage QBank history & wrong bank
 * into IndexedDB without data loss.
 */
export async function migrateLegacyLocalStorage(): Promise<void> {
  try {
    if (typeof localStorage === 'undefined') return;
    if (localStorage.getItem(LEGACY_KEYS.MIGRATED_FLAG) === '1') return;

    const rawHistory = localStorage.getItem(LEGACY_KEYS.QBANK_HISTORY);
    const rawWrong = localStorage.getItem(LEGACY_KEYS.WRONG_BANK);
    if (!rawHistory && !rawWrong) {
      localStorage.setItem(LEGACY_KEYS.MIGRATED_FLAG, '1');
      return;
    }

    const historyObj = rawHistory ? (JSON.parse(rawHistory) as Record<string, any>) : {};
    const wrongObj = rawWrong ? (JSON.parse(rawWrong) as Record<string, any>) : {};
    const now = new Date().toISOString();

    await appDb.transaction('rw', appDb.qbank_attempts, appDb.fsrs_cards, async () => {
      const allIds = new Set([...Object.keys(historyObj), ...Object.keys(wrongObj)]);
      for (const qId of allIds) {
        const existing = await appDb.qbank_attempts.get(qId);
        if (existing) continue;
        const h = historyObj[qId];
        const w = wrongObj[qId];
        const qSnap = w?.question as QBankQuestion | undefined;
        const chapterCode = String(h?.chapterCode || w?.chapterCode || 'ch00');
        const attempts = Number(h?.attempts || (w ? 1 : 0));
        const correctCount = Number(h?.correctCount || 0);
        const wrongCount = Number(w?.wrongCount || Math.max(0, attempts - correctCount));
        const isCorrect = h ? Boolean(h.isCorrect) : false;

        await appDb.qbank_attempts.put({
          questionId: qId,
          chapterCode,
          type: (h?.type || qSnap?.type || 'conceptual') as QBankAttemptRecord['type'],
          difficulty: (h?.difficulty || qSnap?.difficulty || 'hard') as QBankAttemptRecord['difficulty'],
          subtopic: String(h?.subtopic || qSnap?.subtopic || ''),
          lastSelected: (h?.lastSelected || w?.lastSelected || 'A') as QBankAttemptRecord['lastSelected'],
          isCorrect,
          attempts: Math.max(1, attempts),
          correctCount,
          wrongCount,
          timeSpentMs: 0,
          flagged: false,
          inWrongBank: Boolean(w),
          questionSnapshot: qSnap,
          updatedAt: String(h?.updatedAt || w?.lastWrongAt || now),
        });

        if (w && qSnap) {
          const cardId = `wrong:${qId}`;
          const existingCard = await appDb.fsrs_cards.get(cardId);
          if (!existingCard) {
            await appDb.fsrs_cards.put(buildWrongQuestionFsrsCard(qSnap, chapterCode, now));
          }
        }
      }
    });

    localStorage.setItem(LEGACY_KEYS.MIGRATED_FLAG, '1');
  } catch (err) {
    console.warn('[AbbasDB] Legacy localStorage migration skipped:', err);
  }
}

export function buildWrongQuestionFsrsCard(
  question: QBankQuestion,
  chapterCode: string,
  nowIso: string
): FsrsCardRecord {
  const optsText = (['A', 'B', 'C', 'D'] as const)
    .map((k) => `${k}) ${question.options[k] || ''}`)
    .join('\n');
  const distractors = Object.entries(question.distractor_notes || {})
    .map(([k, note]) => `• ${k}: ${note}`)
    .join('\n');
  const backText = [
    `پاسخ صحیح: گزینه ${question.correct} — ${question.options[question.correct] || ''}`,
    '',
    question.explanation || '',
    distractors ? `\nتحلیل گزینه‌های غلط:\n${distractors}` : '',
    question.abbas_ref ? `\nمرجع: ${question.abbas_ref}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const init = createInitialFsrsFields(new Date(nowIso));
  return {
    cardId: `wrong:${question.id}`,
    sourceType: 'qbank_wrong',
    chapterCode,
    subtopic: question.subtopic || 'بانک غلط‌ها',
    front: `[${question.id}] ${question.stem}\n\n${optsText}`,
    back: backText,
    tags: [`Abbas::WrongBank::${chapterCode.toUpperCase()}`, `Abbas::Type::${question.type}`],
    relatedMolecules: question.related_molecules || [],
    ...init,
    updatedAt: nowIso,
  };
}

/**
 * Record a QBank attempt into Dexie. If answered incorrectly, automatically
 * adds/resets the question in Wrong Bank AND queues it into ts-fsrs Smart Review!
 */
export async function recordQBankAttempt(
  question: QBankQuestion,
  selectedOption: 'A' | 'B' | 'C' | 'D',
  chapterCode: string,
  timeSpentMs = 0
): Promise<{ isCorrect: boolean; record: QBankAttemptRecord }> {
  const isCorrect = selectedOption === question.correct;
  const now = new Date().toISOString();

  try {
    const record = await appDb.transaction(
      'rw',
      appDb.qbank_attempts,
      appDb.fsrs_cards,
      appDb.sync_outbox,
      async () => {
        const prev = await appDb.qbank_attempts.get(question.id);
        const next: QBankAttemptRecord = {
          questionId: question.id,
          chapterCode,
          type: question.type,
          difficulty: question.difficulty,
          subtopic: question.subtopic,
          lastSelected: selectedOption,
          isCorrect,
          attempts: (prev?.attempts ?? 0) + 1,
          correctCount: (prev?.correctCount ?? 0) + (isCorrect ? 1 : 0),
          wrongCount: (prev?.wrongCount ?? 0) + (isCorrect ? 0 : 1),
          timeSpentMs: (prev?.timeSpentMs ?? 0) + Math.max(0, Math.round(timeSpentMs)),
          flagged: prev?.flagged ?? false,
          inWrongBank: isCorrect ? Boolean(prev?.inWrongBank) : true,
          questionSnapshot: question,
          updatedAt: now,
        };

        await appDb.qbank_attempts.put(next);
        await enqueueOutbox('qbank_attempts', next.questionId, 'put', now);

        if (!isCorrect) {
          const cardId = `wrong:${question.id}`;
          const existingCard = await appDb.fsrs_cards.get(cardId);
          if (!existingCard) {
            const card = buildWrongQuestionFsrsCard(question, chapterCode, now);
            await appDb.fsrs_cards.put(card);
            await enqueueOutbox('fsrs_cards', card.cardId, 'put', now);
          } else {
            // Pull back into immediate due queue on repeated mistake
            const updatedCard: FsrsCardRecord = {
              ...existingCard,
              due: now,
              lapses: existingCard.lapses + 1,
              updatedAt: now,
            };
            await appDb.fsrs_cards.put(updatedCard);
            await enqueueOutbox('fsrs_cards', updatedCard.cardId, 'put', now);
          }
        }

        return next;
      }
    );
    return { isCorrect, record };
  } catch (err) {
    console.error('[AbbasDB] Failed to record QBank attempt:', err);
    throw err;
  }
}

export async function toggleQuestionFlag(questionId: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    await appDb.transaction('rw', appDb.qbank_attempts, appDb.sync_outbox, async () => {
      const existing = await appDb.qbank_attempts.get(questionId);
      if (!existing) return;
      await appDb.qbank_attempts.put({ ...existing, flagged: !existing.flagged, updatedAt: now });
      await enqueueOutbox('qbank_attempts', questionId, 'put', now);
    });
  } catch (err) {
    console.error('[AbbasDB] toggleQuestionFlag failed:', err);
  }
}

export async function removeQuestionFromWrongBank(questionId: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    await appDb.transaction('rw', appDb.qbank_attempts, appDb.sync_outbox, async () => {
      const existing = await appDb.qbank_attempts.get(questionId);
      if (!existing) return;
      await appDb.qbank_attempts.put({ ...existing, inWrongBank: false, updatedAt: now });
      await enqueueOutbox('qbank_attempts', questionId, 'put', now);
    });
  } catch (err) {
    console.error('[AbbasDB] removeQuestionFromWrongBank failed:', err);
  }
}

export async function clearAllQBankStats(): Promise<void> {
  try {
    await appDb.transaction('rw', appDb.qbank_attempts, appDb.fsrs_cards, async () => {
      await appDb.qbank_attempts.clear();
      await appDb.fsrs_cards.where('sourceType').equals('qbank_wrong').delete();
    });
  } catch (err) {
    console.error('[AbbasDB] clearAllQBankStats failed:', err);
  }
}

/**
 * Seed chapter Anki flashcards into Dexie fsrs_cards (idempotent — never overwrites existing review state).
 */
export async function importAnkiCardsToFsrs(cards: AnkiCardSource[]): Promise<number> {
  if (!cards.length) return 0;
  const now = new Date();
  const nowIso = now.toISOString();
  let added = 0;

  try {
    await appDb.transaction('rw', appDb.fsrs_cards, async () => {
      for (const c of cards) {
        const cardId = `anki:${c.id}`;
        const existing = await appDb.fsrs_cards.get(cardId);
        if (existing) continue;
        const init = createInitialFsrsFields(now);
        await appDb.fsrs_cards.put({
          cardId,
          sourceType: 'anki',
          chapterCode: c.code || 'ch00',
          subtopic: c.subtopic || 'مرور مفهومی',
          front: c.front,
          back: c.back,
          tags: c.tags || [],
          ...init,
          updatedAt: nowIso,
        });
        added += 1;
      }
    });
  } catch (err) {
    console.error('[AbbasDB] importAnkiCardsToFsrs failed:', err);
  }
  return added;
}

export async function saveFsrsCardUpdate(card: FsrsCardRecord): Promise<void> {
  try {
    await appDb.transaction('rw', appDb.fsrs_cards, appDb.sync_outbox, async () => {
      await appDb.fsrs_cards.put(card);
      await enqueueOutbox('fsrs_cards', card.cardId, 'put', card.updatedAt);
    });
  } catch (err) {
    console.error('[AbbasDB] saveFsrsCardUpdate failed:', err);
    throw err;
  }
}

// ============================================================================
// Study Progress: Scroll Position & Pomodoro Focus Logs
// ============================================================================
export async function saveChapterScrollProgress(
  chapterCode: string,
  layer: LayerId,
  scrollY: number,
  progressPct: number
): Promise<void> {
  const id = `scroll:${chapterCode}:${layer}`;
  const now = new Date().toISOString();
  try {
    await appDb.study_progress.put({
      id,
      kind: 'scroll',
      chapterCode,
      layer,
      scrollY: Math.max(0, Math.round(scrollY)),
      progressPct: Math.min(100, Math.max(0, Math.round(progressPct))),
      updatedAt: now,
    });
  } catch (err) {
    console.error('[AbbasDB] saveChapterScrollProgress failed:', err);
  }
}

export async function getChapterScrollProgress(
  chapterCode: string,
  layer: LayerId
): Promise<StudyProgressRecord | undefined> {
  try {
    return await appDb.study_progress.get(`scroll:${chapterCode}:${layer}`);
  } catch {
    return undefined;
  }
}

export async function logPomodoroMinutes(minutesDelta: number, completedSession = false): Promise<void> {
  if (minutesDelta <= 0 && !completedSession) return;
  const dateKey = new Date().toISOString().slice(0, 10);
  const id = `pomodoro:${dateKey}`;
  const now = new Date().toISOString();
  try {
    await appDb.transaction('rw', appDb.study_progress, appDb.sync_outbox, async () => {
      const prev = await appDb.study_progress.get(id);
      const next: StudyProgressRecord = {
        id,
        kind: 'pomodoro',
        dateKey,
        pomodoroMinutes: +((prev?.pomodoroMinutes ?? 0) + minutesDelta).toFixed(2),
        sessionsCount: (prev?.sessionsCount ?? 0) + (completedSession ? 1 : 0),
        updatedAt: now,
      };
      await appDb.study_progress.put(next);
      await enqueueOutbox('study_progress', id, 'put', now);
    });
  } catch (err) {
    console.error('[AbbasDB] logPomodoroMinutes failed:', err);
  }
}

function hashShortText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) {
    h = ((h << 5) + h) ^ text.charCodeAt(i);
  }
  return (h >>> 0).toString(36).slice(0, 7);
}

// ============================================================================
// Chapter Highlights & Personal Notes (Annotations)
// ============================================================================
export async function saveAnnotation(input: {
  id?: string;
  chapterCode: string;
  layer: LayerId;
  blockId: string;
  selectedText?: string;
  quoteText?: string;
  note: string;
  color: HighlightColor;
}): Promise<AnnotationRecord> {
  const now = new Date().toISOString();
  const cleanQuote = input.quoteText?.trim() || '';
  const id =
    input.id ||
    (cleanQuote
      ? `ann:${input.chapterCode}:${input.layer}:${input.blockId}:q_${hashShortText(cleanQuote)}`
      : `ann:${input.chapterCode}:${input.layer}:${input.blockId}`);
  try {
    return await appDb.transaction('rw', appDb.annotations, appDb.sync_outbox, async () => {
      const prev = await appDb.annotations.get(id);
      const rec: AnnotationRecord = {
        id,
        chapterCode: input.chapterCode,
        layer: input.layer,
        blockId: input.blockId,
        selectedText: input.selectedText ?? prev?.selectedText ?? cleanQuote,
        quoteText: cleanQuote || prev?.quoteText || undefined,
        note: input.note,
        color: input.color,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
      };
      await appDb.annotations.put(rec);
      await enqueueOutbox('annotations', id, 'put', now);
      return rec;
    });
  } catch (err) {
    console.error('[AbbasDB] saveAnnotation failed:', err);
    throw err;
  }
}

export async function deleteAnnotation(id: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    await appDb.transaction('rw', appDb.annotations, appDb.sync_outbox, async () => {
      await appDb.annotations.delete(id);
      await enqueueOutbox('annotations', id, 'delete', now);
    });
  } catch (err) {
    console.error('[AbbasDB] deleteAnnotation failed:', err);
  }
}

// ============================================================================
// Smart Chapter Bookmarks (Persisted in Dexie + Synced)
// ============================================================================
export async function toggleBookmark(input: {
  chapterCode: string;
  chapterNum: number;
  layer: LayerId;
  headingId: string;
  headingTitle: string;
  chapterTitle?: string;
}): Promise<{ bookmarked: boolean; record?: BookmarkRecord }> {
  const id = `bm:${input.chapterCode}:${input.layer}:${input.headingId}`;
  const now = new Date().toISOString();
  try {
    return await appDb.transaction('rw', appDb.bookmarks, appDb.sync_outbox, async () => {
      const existing = await appDb.bookmarks.get(id);
      if (existing) {
        await appDb.bookmarks.delete(id);
        await enqueueOutbox('bookmarks', id, 'delete', now);
        return { bookmarked: false };
      }
      const rec: BookmarkRecord = {
        id,
        chapterCode: input.chapterCode,
        chapterNum: input.chapterNum,
        layer: input.layer,
        headingId: input.headingId,
        headingTitle: input.headingTitle,
        chapterTitle: input.chapterTitle,
        createdAt: now,
        updatedAt: now,
      };
      await appDb.bookmarks.put(rec);
      await enqueueOutbox('bookmarks', id, 'put', now);
      return { bookmarked: true, record: rec };
    });
  } catch (err) {
    console.error('[AbbasDB] toggleBookmark failed:', err);
    throw err;
  }
}

export async function deleteBookmark(id: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    await appDb.transaction('rw', appDb.bookmarks, appDb.sync_outbox, async () => {
      await appDb.bookmarks.delete(id);
      await enqueueOutbox('bookmarks', id, 'delete', now);
    });
  } catch (err) {
    console.error('[AbbasDB] deleteBookmark failed:', err);
  }
}

// ============================================================================
// Per-User Personalization Preferences (Dexie + Sync)
// ============================================================================
export const USER_PREFS_KEY = 'app_settings';

export async function getUserPrefsDb(): Promise<UserPrefsRecord | undefined> {
  try {
    return await appDb.user_prefs.get(USER_PREFS_KEY);
  } catch {
    return undefined;
  }
}

export async function saveUserPrefsDb(prefs: UserPreferences): Promise<void> {
  const now = prefs.updatedAt || new Date().toISOString();
  try {
    await appDb.transaction('rw', appDb.user_prefs, appDb.sync_outbox, async () => {
      await appDb.user_prefs.put({
        key: USER_PREFS_KEY,
        value: { ...prefs, updatedAt: now },
        updatedAt: now,
      });
      await enqueueOutbox('user_prefs', USER_PREFS_KEY, 'put', now);
    });
  } catch (err) {
    console.error('[AbbasDB] saveUserPrefsDb failed:', err);
  }
}

// ============================================================================
// Anki CSV Export for Wrong Bank
// ============================================================================
function escapeCsvCell(text: string): string {
  const s = String(text ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportWrongBankToAnkiCsv(wrongAttempts: QBankAttemptRecord[]): void {
  const rows = ['id,front,back,tags'];

  for (const entry of wrongAttempts) {
    const q = entry.questionSnapshot;
    if (!q) continue;
    const chTag = (entry.chapterCode || 'ch00').toUpperCase();
    const subtopicSlug = String(q.subtopic || 'General')
      .trim()
      .replace(/\s+/g, '_')
      .replace(/[^A-Za-z0-9_\u0600-\u06FF-]/g, '');

    const optionsHtml = (['A', 'B', 'C', 'D'] as const)
      .map((k) => `<div><b>${k})</b> ${q.options?.[k] || ''}</div>`)
      .join('');

    const front = `<div dir="rtl"><div><b>[${q.id}]</b> ${q.stem}</div><br/>${optionsHtml}</div>`;

    const distractorsHtml = Object.entries(q.distractor_notes || {})
      .map(([k, note]) => `<li><b>${k}:</b> ${note}</li>`)
      .join('');

    const back =
      `<div dir="rtl">` +
      `<div><b>پاسخ صحیح: گزینه ${q.correct}</b> (${q.options?.[q.correct] || ''})</div>` +
      `<p>${q.explanation || ''}</p>` +
      (distractorsHtml ? `<ul>${distractorsHtml}</ul>` : '') +
      `<div style="font-size:0.85em;opacity:0.8;">مرجع: ${q.abbas_ref || ''}</div>` +
      `</div>`;

    const tags = `Abbas::WrongBank::${chTag} Abbas::Type::${q.type || 'general'} Abbas::${chTag}::${subtopicSlug}`;
    rows.push(
      [
        escapeCsvCell(`wrong_${q.id}`),
        escapeCsvCell(front),
        escapeCsvCell(back),
        escapeCsvCell(tags),
      ].join(',')
    );
  }

  const csvContent = '\uFEFF' + rows.join('\r\n') + '\r\n';
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `abbas-wrong-bank-anki-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
