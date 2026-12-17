export type ThemeId = 'warm' | 'light' | 'dark' | 'oled';
export type ThemeMode = ThemeId;
export type ReaderFontFamily = 'vazirmatn' | 'bnazanin';
export type FontSizeKey = 'sm' | 'md' | 'lg' | 'xl';
export type LineHeightKey = 'compact' | 'comfortable' | 'relaxed';
export type ContentWidthMode = 'standard' | 'wide' | 'full';
export type LayerId = 'full' | 'quick' | 'exam-sheet';
export type PdfLayerKey = 'full' | 'quick' | 'exam-sheet' | 'qbank';
export type QBankQuestionType = 'clinical' | 'experimental' | 'conceptual' | 'data_analysis';
export type RouteTab = 'study' | 'qbank' | 'srs' | 'pdfs' | 'molecules' | 'dashboard' | 'settings';

export interface AppRoute {
  tab: RouteTab;
  chapter?: number;
  layer?: LayerId;
  headingId?: string;
  moleculeId?: string;
  qbankSubTab?: 'practice' | 'wrong' | 'browse';
  qbankChapter?: string;
  questionId?: string;
  qbankType?: QBankQuestionType;
}

export interface ReaderPrefs {
  fontSize: FontSizeKey;
  lineHeight: LineHeightKey;
}

export interface UserPreferences {
  theme: ThemeId;
  lastLightTheme: 'warm' | 'light';
  lastDarkTheme: 'dark' | 'oled';
  fontFamily: ReaderFontFamily;
  fontSize: FontSizeKey;
  lineHeight: LineHeightKey;
  contentWidth: ContentWidthMode;
  defaultTocOpen: boolean;
  showPomodoro: boolean;
  pomodoroFocusMins: number;
  pomodoroBreakMins: number;
  pomodoroSound: boolean;
  updatedAt: string;
}

export interface WebpStats {
  files: number;
  original_bytes: number;
  webp_bytes: number;
  saved_bytes: number;
  reduction_pct: number;
}

export interface FontStats {
  files: string[];
  count: number;
  ttf_bytes: number;
  woff2_bytes: number;
  saved_bytes: number;
  reduction_pct: number;
}

export interface ChapterManifestEntry {
  chapter: number;
  code: string;
  title_fa: string;
  title_en: string;
  pdf_start_page?: number | null;
  pdf_end_page?: number | null;
  book_start_page?: number | null;
  book_end_page?: number | null;
  page_count?: number | null;
  processed: boolean;
  has_full: boolean;
  has_quick: boolean;
  has_exam_sheet: boolean;
  qbank_count: number;
  figure_count: number;
  diagram_count: number;
  mentioned_molecules_count?: number;
  offline_bytes: number;
  offline_urls: string[];
  pdf_outputs: Record<PdfLayerKey, boolean>;
  pdf_paths: Partial<Record<PdfLayerKey, string>>;
  pdf_release_urls?: Partial<Record<PdfLayerKey, string>>;
  pdf_sizes: Partial<Record<PdfLayerKey, number>>;
  pdf_pages: Partial<Record<PdfLayerKey, number>>;
  updated_at: string;
}

export interface Manifest {
  compiler_version?: number;
  generated_at: string;
  book_title: string;
  total_chapters: number;
  processed_chapters: number;
  total_questions: number;
  total_molecules: number;
  total_anki_cards: number;
  search_index_count?: number;
  webp_stats?: WebpStats;
  font_stats?: FontStats;
  chapters: ChapterManifestEntry[];
}

export interface HeadingItem {
  id: string;
  level: 2 | 3;
  title: string;
}

export interface MarkdownBlock {
  type: 'markdown';
  id: string;
  html: string;
}

export interface CalloutBlock {
  type: 'at-a-glance' | 'exam-trap' | 'clinical-pearl';
  id: string;
  titleHtml: string;
  html: string;
}

export interface CaseBlock {
  type: 'case';
  id: string;
  caseNumber: number;
  titleHtml: string;
  stemHtml: string;
  answerHtml: string;
}

export interface DiagramBlock {
  type: 'diagram';
  id: string;
  title: string;
  src: string;
  captionHtml: string;
  nodeIds: string[];
}

export type ChapterBlock = MarkdownBlock | CalloutBlock | CaseBlock | DiagramBlock;

export interface CompiledLayer {
  headings: HeadingItem[];
  blocks: ChapterBlock[];
}

export interface CompiledChapterBundle {
  chapter: number;
  code: string;
  title_fa: string;
  title_en: string;
  abbas_pages: string;
  updated_at: string;
  layers: Record<LayerId, CompiledLayer | null>;
  mentioned_molecules: string[];
  qbank_count: number;
  figure_count: number;
  diagram_count: number;
  pdf_paths: Partial<Record<PdfLayerKey, string>>;
  pdf_release_urls?: Partial<Record<PdfLayerKey, string>>;
  pdf_sizes: Partial<Record<PdfLayerKey, number>>;
  pdf_pages: Partial<Record<PdfLayerKey, number>>;
}

export interface Molecule {
  id: string;
  name: string;
  category: string;
  source_cells?: string[];
  target_cells?: string[];
  key_function?: string;
  clinical_note?: string;
  chapters?: number[];
}

export interface QBankQuestion {
  id: string;
  subtopic: string;
  type: QBankQuestionType;
  difficulty: 'hard' | 'very_hard';
  stem: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  correct: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  distractor_notes: Partial<Record<'A' | 'B' | 'C' | 'D', string>>;
  abbas_ref: string;
  related_molecules?: string[];
}

export interface QBankIndexEntry {
  chapter: number;
  code: string;
  title_fa: string;
  title_en: string;
  count: number;
  subtopics: string[];
  types: Partial<Record<QBankQuestionType, number>>;
}

export interface AnkiCardSource {
  id: string;
  chapter: number | null;
  code: string;
  subtopic: string;
  front: string;
  back: string;
  tags: string[];
}

export interface SearchIndexDoc {
  id: string;
  kind: 'chapter' | 'section' | 'molecule' | 'question';
  title: string;
  subtitle: string;
  body: string;
  chapter?: number;
  code?: string;
  layer?: LayerId;
  headingId?: string;
  moleculeId?: string;
  questionId?: string;
  qType?: string;
  chapters?: number[];
}

export interface SearchResultItem extends SearchIndexDoc {
  score: number;
}

// ============================================================================
// Dexie Local-First Database Models (Phase 3)
// ============================================================================
export interface QBankAttemptRecord {
  questionId: string;
  chapterCode: string;
  type: QBankQuestionType;
  difficulty: 'hard' | 'very_hard';
  subtopic: string;
  lastSelected: 'A' | 'B' | 'C' | 'D';
  isCorrect: boolean;
  attempts: number;
  correctCount: number;
  wrongCount: number;
  timeSpentMs: number;
  flagged: boolean;
  inWrongBank: boolean;
  questionSnapshot?: QBankQuestion;
  updatedAt: string;
}

export interface FsrsCardRecord {
  cardId: string;
  sourceType: 'anki' | 'qbank_wrong';
  chapterCode: string;
  subtopic: string;
  front: string;
  back: string;
  tags: string[];
  relatedMolecules?: string[];
  relatedHeadingId?: string;
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: number;
  lastReview?: string;
  updatedAt: string;
}

export interface StudyProgressRecord {
  id: string; // e.g., "scroll:ch03:full" or "pomodoro:2026-12-17"
  kind: 'scroll' | 'pomodoro';
  chapterCode?: string;
  layer?: LayerId;
  scrollY?: number;
  progressPct?: number;
  completedHeadings?: string[];
  dateKey?: string;
  pomodoroMinutes?: number;
  sessionsCount?: number;
  updatedAt: string;
}

export type HighlightColor = 'amber' | 'teal' | 'rose' | 'slate';

export interface AnnotationRecord {
  id: string;
  chapterCode: string;
  layer: LayerId;
  blockId: string;
  selectedText?: string;
  quoteText?: string;
  note: string;
  color: HighlightColor;
  createdAt: string;
  updatedAt: string;
}

export interface BookmarkRecord {
  id: string; // e.g., "bm:ch03:full:heading-1"
  chapterCode: string;
  chapterNum: number;
  layer: LayerId;
  headingId: string;
  headingTitle: string;
  chapterTitle?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserPrefsRecord {
  key: string; // e.g., "app_settings"
  value: UserPreferences;
  updatedAt: string;
}

export interface SyncOutboxRecord {
  seq?: number;
  tableName: 'qbank_attempts' | 'fsrs_cards' | 'study_progress' | 'annotations' | 'bookmarks' | 'user_prefs';
  recordId: string;
  op: 'put' | 'delete';
  updatedAt: string;
  synced: 0 | 1;
}
