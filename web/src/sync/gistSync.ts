import { appDb } from '../db/appDb';
import { getGistConfig, saveGistConfig } from '../utils/prefs';
import {
  buildBackupPayload,
  mergeBackupPayload,
  type AbbasBackupPayload,
  type MergeSummary,
} from './backupJson';

const GIST_FILENAME = 'abbas-immunology-sync.json';
const GIST_DESCRIPTION = 'Abbas Immunology PWA — Encrypted/Private Study Sync Data';

interface GithubGistFile {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GithubGistResponse {
  id: string;
  description?: string;
  files?: Record<string, GithubGistFile>;
}

function gistHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function findExistingSyncGist(token: string): Promise<GithubGistResponse | null> {
  const res = await fetch('https://api.github.com/gists?per_page=50', {
    headers: gistHeaders(token),
  });
  if (!res.ok) {
    throw new Error(`خطای احراز هویت GitHub (HTTP ${res.status}). دسترسی gist توکن را بررسی کنید.`);
  }
  const list = (await res.json()) as GithubGistResponse[];
  const found = list.find((g) => Boolean(g.files && g.files[GIST_FILENAME]));
  return found ?? null;
}

async function fetchGistDetail(token: string, gistId: string): Promise<GithubGistResponse | null> {
  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers: gistHeaders(token),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`خطا در خواندن Gist (HTTP ${res.status})`);
  }
  return (await res.json()) as GithubGistResponse;
}

async function readGistPayload(gist: GithubGistResponse, token: string): Promise<AbbasBackupPayload | null> {
  const file = gist.files?.[GIST_FILENAME];
  if (!file) return null;
  let content = file.content || '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url, { headers: { Authorization: `Bearer ${token.trim()}` } });
    if (rawRes.ok) content = await rawRes.text();
  }
  if (!content.trim()) return null;
  return JSON.parse(content) as AbbasBackupPayload;
}

/**
 * Bidirectional Private Gist Sync:
 * 1. Pull remote Gist (auto-discovers or creates one) and LWW-merge into IndexedDB.
 * 2. Build fresh merged payload and push back to Private Gist.
 * 3. Mark local sync_outbox entries as synced.
 */
export async function syncWithGithubGist(tokenOverride?: string): Promise<{
  gistId: string;
  merged: MergeSummary;
  syncedAt: string;
}> {
  const cfg = getGistConfig();
  const token = (tokenOverride ?? cfg.token).trim();
  if (!token) {
    throw new Error('ابتدا GitHub Personal Access Token (با دسترسی gist) را وارد کنید.');
  }

  let gist: GithubGistResponse | null = null;
  if (cfg.gistId) {
    gist = await fetchGistDetail(token, cfg.gistId);
  }
  if (!gist) {
    const discovered = await findExistingSyncGist(token);
    if (discovered) {
      gist = await fetchGistDetail(token, discovered.id);
    }
  }

  let merged: MergeSummary = {
    qbankMerged: 0,
    fsrsMerged: 0,
    progressMerged: 0,
    annotationsMerged: 0,
    bookmarksMerged: 0,
    prefsMerged: 0,
  };

  if (gist) {
    const remotePayload = await readGistPayload(gist, token);
    if (remotePayload) {
      merged = await mergeBackupPayload(remotePayload);
    }
  }

  const finalPayload = await buildBackupPayload();
  const bodyJson = JSON.stringify({
    description: GIST_DESCRIPTION,
    public: false,
    files: {
      [GIST_FILENAME]: {
        content: JSON.stringify(finalPayload),
      },
    },
  });

  let finalGistId = gist?.id || '';
  if (finalGistId) {
    const patchRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(finalGistId)}`, {
      method: 'PATCH',
      headers: gistHeaders(token),
      body: bodyJson,
    });
    if (!patchRes.ok) {
      throw new Error(`به‌روزرسانی Gist ناموفق بود (HTTP ${patchRes.status})`);
    }
  } else {
    const createRes = await fetch('https://api.github.com/gists', {
      method: 'POST',
      headers: gistHeaders(token),
      body: bodyJson,
    });
    if (!createRes.ok) {
      throw new Error(`ساخت Private Gist ناموفق بود (HTTP ${createRes.status})`);
    }
    const created = (await createRes.json()) as GithubGistResponse;
    finalGistId = created.id;
  }

  const syncedAt = new Date().toISOString();
  saveGistConfig({ token, gistId: finalGistId, lastSyncAt: syncedAt });

  // Clear pending sync outbox
  await appDb.sync_outbox.where('synced').equals(0).modify({ synced: 1 });

  return { gistId: finalGistId, merged, syncedAt };
}
