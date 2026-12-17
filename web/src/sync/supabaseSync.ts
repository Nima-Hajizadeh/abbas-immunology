import type { SupabaseClient } from '@supabase/supabase-js';
import { appDb } from '../db/appDb';
import { buildBackupPayload, mergeBackupPayload, type MergeSummary } from './backupJson';
import type {
  AnnotationRecord,
  BookmarkRecord,
  FsrsCardRecord,
  QBankAttemptRecord,
  StudyProgressRecord,
  UserPrefsRecord,
} from '../types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    const { createClient } = await import('@supabase/supabase-js');
    cachedClient = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return cachedClient;
}

export async function signInSupabaseMagicLink(email: string): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) throw new Error('Supabase پیکربندی نشده است.');
  const { error } = await client.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: window.location.origin + (import.meta.env.BASE_URL || '/'),
    },
  });
  if (error) throw new Error(error.message);
}

export async function getSupabaseUserEmail(): Promise<string | null> {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data.user?.email ?? null;
}

export async function signOutSupabase(): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

/**
 * Full bidirectional LWW sync against Supabase PostgreSQL tables protected by RLS.
 * Automatically activates once VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
 */
export async function syncWithSupabase(): Promise<{ merged: MergeSummary; syncedAt: string }> {
  const client = await getSupabaseClient();
  if (!client) {
    throw new Error('متغیرهای VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY تنظیم نشده‌اند.');
  }

  const { data: userData, error: userErr } = await client.auth.getUser();
  if (userErr || !userData.user) {
    throw new Error('برای سینک با Supabase ابتدا وارد حساب کاربری شوید.');
  }
  const userId = userData.user.id;

  // 1. Pull remote rows (bookmarks & user_prefs degrade gracefully on older schema deployments)
  const [attemptsRes, fsrsRes, progRes, annRes, bmRes, prefsRes] = await Promise.all([
    client.from('qbank_attempts').select('payload'),
    client.from('fsrs_cards').select('payload'),
    client.from('study_progress').select('payload'),
    client.from('annotations').select('payload'),
    client.from('bookmarks').select('payload'),
    client.from('user_prefs').select('payload'),
  ]);

  if (attemptsRes.error) throw new Error(attemptsRes.error.message);
  if (fsrsRes.error) throw new Error(fsrsRes.error.message);
  if (progRes.error) throw new Error(progRes.error.message);
  if (annRes.error) throw new Error(annRes.error.message);

  const merged = await mergeBackupPayload({
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    app: 'abbas-immunology-pwa',
    tables: {
      qbank_attempts: (attemptsRes.data || []).map((r) => r.payload as QBankAttemptRecord),
      fsrs_cards: (fsrsRes.data || []).map((r) => r.payload as FsrsCardRecord),
      study_progress: (progRes.data || []).map((r) => r.payload as StudyProgressRecord),
      annotations: (annRes.data || []).map((r) => r.payload as AnnotationRecord),
      bookmarks: bmRes.error ? [] : (bmRes.data || []).map((r) => r.payload as BookmarkRecord),
      user_prefs: prefsRes.error ? [] : (prefsRes.data || []).map((r) => r.payload as UserPrefsRecord),
    },
  });

  // 2. Upsert freshly merged local state back to Supabase
  const snapshot = await buildBackupPayload();

  if (snapshot.tables.qbank_attempts.length > 0) {
    const { error } = await client.from('qbank_attempts').upsert(
      snapshot.tables.qbank_attempts.map((row) => ({
        user_id: userId,
        question_id: row.questionId,
        chapter_code: row.chapterCode,
        is_correct: row.isCorrect,
        in_wrong_bank: row.inWrongBank,
        payload: row,
        updated_at: row.updatedAt,
      })),
      { onConflict: 'user_id,question_id' }
    );
    if (error) throw new Error(error.message);
  }

  if (snapshot.tables.fsrs_cards.length > 0) {
    const { error } = await client.from('fsrs_cards').upsert(
      snapshot.tables.fsrs_cards.map((row) => ({
        user_id: userId,
        card_id: row.cardId,
        chapter_code: row.chapterCode,
        due_at: row.due,
        payload: row,
        updated_at: row.updatedAt,
      })),
      { onConflict: 'user_id,card_id' }
    );
    if (error) throw new Error(error.message);
  }

  if (snapshot.tables.study_progress.length > 0) {
    const { error } = await client.from('study_progress').upsert(
      snapshot.tables.study_progress.map((row) => ({
        user_id: userId,
        progress_id: row.id,
        kind: row.kind,
        payload: row,
        updated_at: row.updatedAt,
      })),
      { onConflict: 'user_id,progress_id' }
    );
    if (error) throw new Error(error.message);
  }

  if (snapshot.tables.annotations.length > 0) {
    const { error } = await client.from('annotations').upsert(
      snapshot.tables.annotations.map((row) => ({
        user_id: userId,
        annotation_id: row.id,
        chapter_code: row.chapterCode,
        block_id: row.blockId,
        payload: row,
        updated_at: row.updatedAt,
      })),
      { onConflict: 'user_id,annotation_id' }
    );
    if (error) throw new Error(error.message);
  }

  if (!bmRes.error && (snapshot.tables.bookmarks || []).length > 0) {
    await client.from('bookmarks').upsert(
      (snapshot.tables.bookmarks || []).map((row) => ({
        user_id: userId,
        bookmark_id: row.id,
        chapter_code: row.chapterCode,
        heading_id: row.headingId,
        payload: row,
        updated_at: row.updatedAt,
      })),
      { onConflict: 'user_id,bookmark_id' }
    );
  }

  if (!prefsRes.error && (snapshot.tables.user_prefs || []).length > 0) {
    await client.from('user_prefs').upsert(
      (snapshot.tables.user_prefs || []).map((row) => ({
        user_id: userId,
        pref_key: row.key,
        payload: row,
        updated_at: row.updatedAt,
      })),
      { onConflict: 'user_id,pref_key' }
    );
  }

  await appDb.sync_outbox.where('synced').equals(0).modify({ synced: 1 });

  return { merged, syncedAt: new Date().toISOString() };
}
