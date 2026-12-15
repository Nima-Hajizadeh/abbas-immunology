const KEYS = {
  THEME: 'abbas_theme_v1',
  QBANK_HISTORY: 'abbas_qbank_history_v1',
  WRONG_BANK: 'abbas_wrong_bank_v1',
  READER_PREFS: 'abbas_reader_prefs_v1',
};

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toFa(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem(KEYS.THEME);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(KEYS.THEME, theme);
  } catch {
    // ignore
  }
}

export function getReaderPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS.READER_PREFS) || '{}');
    return {
      fontSize: ['sm', 'md', 'lg'].includes(raw.fontSize) ? raw.fontSize : 'md',
      lineHeight: ['compact', 'comfortable', 'relaxed'].includes(raw.lineHeight)
        ? raw.lineHeight
        : 'comfortable',
    };
  } catch {
    return { fontSize: 'md', lineHeight: 'comfortable' };
  }
}

export function saveReaderPrefs(prefs) {
  try {
    localStorage.setItem(KEYS.READER_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function getQBankHistory() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.QBANK_HISTORY) || '{}');
  } catch {
    return {};
  }
}

export function getWrongBank() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.WRONG_BANK) || '{}');
  } catch {
    return {};
  }
}

export function recordQuestionAttempt(question, selectedOption, chapterCode) {
  const isCorrect = selectedOption === question.correct;
  const now = new Date().toISOString();

  const history = getQBankHistory();
  const prev = history[question.id] || { attempts: 0, correctCount: 0 };
  history[question.id] = {
    id: question.id,
    chapterCode,
    type: question.type,
    difficulty: question.difficulty,
    subtopic: question.subtopic,
    lastSelected: selectedOption,
    isCorrect,
    attempts: prev.attempts + 1,
    correctCount: prev.correctCount + (isCorrect ? 1 : 0),
    updatedAt: now,
  };
  try {
    localStorage.setItem(KEYS.QBANK_HISTORY, JSON.stringify(history));
  } catch {
    // ignore
  }

  const wrongBank = getWrongBank();
  if (!isCorrect) {
    const existing = wrongBank[question.id];
    wrongBank[question.id] = {
      question,
      chapterCode,
      lastSelected: selectedOption,
      wrongCount: (existing?.wrongCount || 0) + 1,
      lastWrongAt: now,
    };
    try {
      localStorage.setItem(KEYS.WRONG_BANK, JSON.stringify(wrongBank));
    } catch {
      // ignore
    }
  }

  return { history, wrongBank, isCorrect };
}

export function removeFromWrongBank(questionId) {
  const wrongBank = getWrongBank();
  delete wrongBank[questionId];
  try {
    localStorage.setItem(KEYS.WRONG_BANK, JSON.stringify(wrongBank));
  } catch {
    // ignore
  }
  return wrongBank;
}

export function clearQBankProgress() {
  try {
    localStorage.removeItem(KEYS.QBANK_HISTORY);
    localStorage.removeItem(KEYS.WRONG_BANK);
  } catch {
    // ignore
  }
}

function escapeCsvCell(text) {
  const s = String(text ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportWrongBankToAnkiCsv(wrongItems) {
  const rows = ['id,front,back,tags'];

  for (const entry of wrongItems) {
    const q = entry.question;
    const chTag = (entry.chapterCode || 'ch00').toUpperCase();
    const subtopicSlug = String(q.subtopic || 'General')
      .trim()
      .replace(/\s+/g, '_')
      .replace(/[^A-Za-z0-9_\u0600-\u06FF-]/g, '');

    const optionsHtml = ['A', 'B', 'C', 'D']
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
