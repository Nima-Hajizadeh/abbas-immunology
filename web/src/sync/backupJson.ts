import { appDb } from '../db/appDb';
import type {
  AnnotationRecord,
  BookmarkRecord,
  FsrsCardRecord,
  QBankAttemptRecord,
  StudyProgressRecord,
  UserPrefsRecord,
} from '../types';
import { sanitizeUserPreferences, saveLocalUserPreferences } from '../utils/prefs';

export interface AbbasBackupPayload {
  schemaVersion: 1 | 2;
  exportedAt: string;
  app: 'abbas-immunology-pwa';
  tables: {
    qbank_attempts: QBankAttemptRecord[];
    fsrs_cards: FsrsCardRecord[];
    study_progress: StudyProgressRecord[];
    annotations: AnnotationRecord[];
    bookmarks?: BookmarkRecord[];
    user_prefs?: UserPrefsRecord[];
  };
}

export async function buildBackupPayload(): Promise<AbbasBackupPayload> {
  const [qbank_attempts, fsrs_cards, study_progress, annotations, bookmarks, user_prefs] =
    await Promise.all([
      appDb.qbank_attempts.toArray(),
      appDb.fsrs_cards.toArray(),
      appDb.study_progress.toArray(),
      appDb.annotations.toArray(),
      appDb.bookmarks.toArray(),
      appDb.user_prefs.toArray(),
    ]);

  return {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    app: 'abbas-immunology-pwa',
    tables: {
      qbank_attempts,
      fsrs_cards,
      study_progress,
      annotations,
      bookmarks,
      user_prefs,
    },
  };
}

export interface MergeSummary {
  qbankMerged: number;
  fsrsMerged: number;
  progressMerged: number;
  annotationsMerged: number;
  bookmarksMerged: number;
  prefsMerged: number;
}

function isNewer(incomingIso?: string, existingIso?: string): boolean {
  if (!existingIso) return true;
  if (!incomingIso) return false;
  return new Date(incomingIso).getTime() >= new Date(existingIso).getTime();
}

/**
 * Smart Last-Write-Wins (updatedAt) merge into Dexie so restoring a backup or
 * syncing across devices never clobbers newer study progress, bookmarks, or user settings.
 */
export async function mergeBackupPayload(payload: AbbasBackupPayload): Promise<MergeSummary> {
  if (!payload || !payload.tables) {
    throw new Error('فرمت فایل بکاپ نامعتبر است.');
  }

  let qbankMerged = 0;
  let fsrsMerged = 0;
  let progressMerged = 0;
  let annotationsMerged = 0;
  let bookmarksMerged = 0;
  let prefsMerged = 0;

  await appDb.transaction(
    'rw',
    [
      appDb.qbank_attempts,
      appDb.fsrs_cards,
      appDb.study_progress,
      appDb.annotations,
      appDb.bookmarks,
      appDb.user_prefs,
    ],
    async () => {
      for (const item of payload.tables.qbank_attempts || []) {
        if (!item?.questionId) continue;
        const local = await appDb.qbank_attempts.get(item.questionId);
        if (!local || isNewer(item.updatedAt, local.updatedAt)) {
          await appDb.qbank_attempts.put(item);
          qbankMerged += 1;
        }
      }

      for (const card of payload.tables.fsrs_cards || []) {
        if (!card?.cardId) continue;
        const local = await appDb.fsrs_cards.get(card.cardId);
        if (!local || isNewer(card.updatedAt, local.updatedAt)) {
          await appDb.fsrs_cards.put(card);
          fsrsMerged += 1;
        }
      }

      for (const prog of payload.tables.study_progress || []) {
        if (!prog?.id) continue;
        const local = await appDb.study_progress.get(prog.id);
        if (!local || isNewer(prog.updatedAt, local.updatedAt)) {
          await appDb.study_progress.put(prog);
          progressMerged += 1;
        }
      }

      for (const ann of payload.tables.annotations || []) {
        if (!ann?.id) continue;
        const local = await appDb.annotations.get(ann.id);
        if (!local || isNewer(ann.updatedAt, local.updatedAt)) {
          await appDb.annotations.put(ann);
          annotationsMerged += 1;
        }
      }

      for (const bm of payload.tables.bookmarks || []) {
        if (!bm?.id) continue;
        const local = await appDb.bookmarks.get(bm.id);
        if (!local || isNewer(bm.updatedAt, local.updatedAt)) {
          await appDb.bookmarks.put(bm);
          bookmarksMerged += 1;
        }
      }

      for (const prefRec of payload.tables.user_prefs || []) {
        if (!prefRec?.key || !prefRec?.value) continue;
        const local = await appDb.user_prefs.get(prefRec.key);
        if (!local || isNewer(prefRec.updatedAt, local.updatedAt)) {
          const clean = sanitizeUserPreferences({ ...prefRec.value, updatedAt: prefRec.updatedAt });
          await appDb.user_prefs.put({
            key: prefRec.key,
            value: clean,
            updatedAt: clean.updatedAt,
          });
          if (prefRec.key === 'app_settings') {
            saveLocalUserPreferences(clean);
          }
          prefsMerged += 1;
        }
      }
    }
  );

  return {
    qbankMerged,
    fsrsMerged,
    progressMerged,
    annotationsMerged,
    bookmarksMerged,
    prefsMerged,
  };
}

export async function downloadJsonBackup(): Promise<void> {
  const payload = await buildBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = `abbas-immunology-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
