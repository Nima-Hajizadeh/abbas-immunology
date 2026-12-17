import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type { FsrsCardRecord } from '../types';
import { toFa } from '../utils/bidi';

const scheduler = fsrs(
  generatorParameters({
    enable_fuzz: true,
    enable_short_term: true,
    maximum_interval: 365,
  })
);

export type FsrsRatingChoice = typeof Rating.Again | typeof Rating.Hard | typeof Rating.Good | typeof Rating.Easy;

export const FSRS_RATING_OPTIONS: {
  rating: FsrsRatingChoice;
  label: string;
  keyHint: string;
  tone: 'danger' | 'warn' | 'accent' | 'success';
}[] = [
  { rating: Rating.Again, label: 'دوباره', keyHint: '1', tone: 'danger' },
  { rating: Rating.Hard, label: 'سخت', keyHint: '2', tone: 'warn' },
  { rating: Rating.Good, label: 'خوب', keyHint: '3', tone: 'accent' },
  { rating: Rating.Easy, label: 'آسان', keyHint: '4', tone: 'success' },
];

export function createInitialFsrsFields(now = new Date()): Pick<
  FsrsCardRecord,
  'due' | 'stability' | 'difficulty' | 'elapsedDays' | 'scheduledDays' | 'reps' | 'lapses' | 'state'
> {
  const c = createEmptyCard(now);
  return {
    due: c.due.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsedDays: c.elapsed_days,
    scheduledDays: c.scheduled_days,
    reps: c.reps,
    lapses: c.lapses,
    state: Number(c.state),
  };
}

function toTsFsrsCard(rec: FsrsCardRecord): Card {
  return {
    due: new Date(rec.due),
    stability: rec.stability,
    difficulty: rec.difficulty,
    elapsed_days: rec.elapsedDays,
    scheduled_days: rec.scheduledDays,
    reps: rec.reps,
    lapses: rec.lapses,
    state: rec.state as State,
    last_review: rec.lastReview ? new Date(rec.lastReview) : undefined,
  };
}

export function formatIntervalFa(nextDue: Date, now: Date): string {
  const diffMs = Math.max(0, nextDue.getTime() - now.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) {
    return `${toFa(Math.max(1, mins))} دقیقه`;
  }
  const hours = Math.round(mins / 60);
  if (hours < 24) {
    return `${toFa(hours)} ساعت`;
  }
  const days = Math.round(hours / 24);
  if (days < 30) {
    return `${toFa(days)} روز`;
  }
  const months = Math.round(days / 30);
  if (months < 12) {
    return `${toFa(months)} ماه`;
  }
  const years = (days / 365).toFixed(1);
  return `${toFa(years)} سال`;
}

export function previewFsrsIntervals(
  rec: FsrsCardRecord,
  now = new Date()
): Record<FsrsRatingChoice, string> {
  const card = toTsFsrsCard(rec);
  const res = scheduler.repeat(card, now);
  return {
    [Rating.Again]: formatIntervalFa(res[Rating.Again].card.due, now),
    [Rating.Hard]: formatIntervalFa(res[Rating.Hard].card.due, now),
    [Rating.Good]: formatIntervalFa(res[Rating.Good].card.due, now),
    [Rating.Easy]: formatIntervalFa(res[Rating.Easy].card.due, now),
  };
}

export function applyFsrsRating(
  rec: FsrsCardRecord,
  rating: Grade,
  now = new Date()
): FsrsCardRecord {
  const card = toTsFsrsCard(rec);
  const outcome = scheduler.next(card, now, rating);
  const nextCard = outcome.card;
  const nowIso = now.toISOString();

  return {
    ...rec,
    due: nextCard.due.toISOString(),
    stability: nextCard.stability,
    difficulty: nextCard.difficulty,
    elapsedDays: nextCard.elapsed_days,
    scheduledDays: nextCard.scheduled_days,
    reps: nextCard.reps,
    lapses: nextCard.lapses,
    state: Number(nextCard.state),
    lastReview: nowIso,
    updatedAt: nowIso,
  };
}
