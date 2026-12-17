import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SlidersHorizontal, Timer, Volume2, VolumeX } from 'lucide-react';
import { logPomodoroMinutes } from '../db/appDb';
import { useUserPrefs } from '../context/UserPrefsContext';
import { toFa } from '../utils/bidi';

const FOCUS_PRESETS = [15, 25, 45, 50];
const BREAK_PRESETS = [5, 10, 15];

function playSoftChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 gentle chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.18);
      gain.gain.setValueAtTime(0.001, now + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.18 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.18 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.18);
      osc.stop(now + idx * 0.18 + 0.58);
    });
    window.setTimeout(() => void ctx.close(), 1200);
  } catch {
    // ignore audio restrictions
  }
}

export default function PomodoroWidget() {
  const { prefs, updatePrefs } = useUserPrefs();
  const focusSeconds = Math.max(60, prefs.pomodoroFocusMins * 60);
  const breakSeconds = Math.max(60, prefs.pomodoroBreakMins * 60);

  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(focusSeconds);
  const [running, setRunning] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [customFocusInput, setCustomFocusInput] = useState(String(prefs.pomodoroFocusMins));
  const [customBreakInput, setCustomBreakInput] = useState(String(prefs.pomodoroBreakMins));

  const elapsedFocusSecRef = useRef(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // Sync displayed duration when preferences change while paused
  useEffect(() => {
    setCustomFocusInput(String(prefs.pomodoroFocusMins));
    setCustomBreakInput(String(prefs.pomodoroBreakMins));
    if (!running) {
      setSecondsLeft(phase === 'focus' ? focusSeconds : breakSeconds);
    }
  }, [prefs.pomodoroFocusMins, prefs.pomodoroBreakMins, focusSeconds, breakSeconds, phase, running]);

  // Close config popover on outside click or Escape
  useEffect(() => {
    if (!configOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setConfigOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfigOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [configOpen]);

  const flushStudySeconds = (completedSession = false) => {
    const secs = elapsedFocusSecRef.current;
    elapsedFocusSecRef.current = 0;
    if (secs >= 1 || completedSession) {
      const mins = Math.max(0.05, +(secs / 60).toFixed(2));
      void logPomodoroMinutes(mins, completedSession);
    }
  };

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (phase === 'focus') {
        elapsedFocusSecRef.current += 1;
        if (elapsedFocusSecRef.current >= 60) {
          flushStudySeconds(false);
        }
      }
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (prefs.pomodoroSound) {
            playSoftChime();
          }
          if (phase === 'focus') {
            flushStudySeconds(true);
            setPhase('break');
            return breakSeconds;
          }
          setPhase('focus');
          return focusSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [running, phase, focusSeconds, breakSeconds, prefs.pomodoroSound]);

  useEffect(() => {
    return () => {
      if (elapsedFocusSecRef.current >= 1) {
        flushStudySeconds(false);
      }
    };
  }, []);

  const handleToggle = () => {
    if (running) {
      setRunning(false);
      if (phase === 'focus') flushStudySeconds(false);
    } else {
      setRunning(true);
    }
  };

  const handleReset = () => {
    if (running && phase === 'focus') {
      flushStudySeconds(false);
    }
    setRunning(false);
    setSecondsLeft(phase === 'focus' ? focusSeconds : breakSeconds);
  };

  const applyFocusMins = (mins: number) => {
    const clamped = Math.max(1, Math.min(120, Math.round(mins)));
    updatePrefs({ pomodoroFocusMins: clamped });
    setRunning(false);
    setPhase('focus');
    setSecondsLeft(clamped * 60);
  };

  const applyBreakMins = (mins: number) => {
    const clamped = Math.max(1, Math.min(45, Math.round(mins)));
    updatePrefs({ pomodoroBreakMins: clamped });
    if (phase === 'break') {
      setRunning(false);
      setSecondsLeft(clamped * 60);
    }
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${toFa(String(mins).padStart(2, '0'))}:${toFa(String(secs).padStart(2, '0'))}`;
  const isDirty = running || secondsLeft !== (phase === 'focus' ? focusSeconds : breakSeconds);

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <div
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs transition-colors ${
          running
            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-text)]'
            : 'bg-[var(--bg-subtle)]/75 border-[var(--border-subtle)] text-[var(--text-secondary)]'
        }`}
        data-testid="pomodoro-widget"
      >
        <Timer className="w-3.5 h-3.5 shrink-0 opacity-80" />
        <button
          type="button"
          onClick={() => setConfigOpen((o) => !o)}
          className="font-mono text-[12px] min-w-[42px] text-center hover:text-[var(--text-primary)]"
          dir="ltr"
          title="تنظیم دستی زمان پومودورو"
          data-testid="pomodoro-clock"
        >
          {formatted}
        </button>
        <button
          type="button"
          onClick={handleToggle}
          className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
          title={running ? 'توقف و ثبت زمان مطالعه' : 'شروع تایمر پومودورو'}
          aria-label={running ? 'توقف پومودورو' : 'شروع پومودورو'}
          data-testid="pomodoro-toggle"
        >
          {running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        </button>
        {isDirty && (
          <button
            type="button"
            onClick={handleReset}
            className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
            title="ریست تایمر"
            aria-label="ریست تایمر"
            data-testid="pomodoro-reset"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setConfigOpen((o) => !o)}
          className={`p-1 rounded hover:bg-[var(--bg-hover)] transition-colors ${
            configOpen ? 'text-[var(--accent-text)] bg-[var(--bg-hover)]' : 'text-[var(--text-muted)]'
          }`}
          title="تنظیم زمان تمرکز و استراحت"
          aria-label="تنظیم پومودورو"
          data-testid="pomodoro-config-btn"
        >
          <SlidersHorizontal className="w-3 h-3" />
        </button>
      </div>

      {configOpen && (
        <div
          className="absolute left-0 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-4 z-50 space-y-3.5 animate-fade-in"
          data-testid="pomodoro-popover"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-primary)]">تنظیمات تایمر پومودورو</span>
            <div className="inline-flex rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setPhase('focus');
                  setSecondsLeft(focusSeconds);
                }}
                className={`px-2 py-0.5 rounded-md ${
                  phase === 'focus'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                تمرکز
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setPhase('break');
                  setSecondsLeft(breakSeconds);
                }}
                className={`px-2 py-0.5 rounded-md ${
                  phase === 'break'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                استراحت
              </button>
            </div>
          </div>

          {/* Focus duration presets + manual input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>مدت تمرکز (دقیقه)</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {toFa(prefs.pomodoroFocusMins)} دق
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {FOCUS_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => applyFocusMins(m)}
                  data-testid={`pomodoro-preset-${m}`}
                  className={`py-1 rounded-lg text-xs transition-colors ${
                    prefs.pomodoroFocusMins === m
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {toFa(m)}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 pt-1">
              <input
                type="number"
                min={1}
                max={120}
                value={customFocusInput}
                onChange={(e) => setCustomFocusInput(e.target.value)}
                dir="ltr"
                data-testid="pomodoro-focus-input"
                className="w-20 px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-page)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-center focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => {
                  const n = Number(customFocusInput);
                  if (Number.isFinite(n) && n >= 1) applyFocusMins(n);
                }}
                data-testid="pomodoro-apply-focus"
                className="flex-1 py-1 px-2.5 rounded-lg text-xs font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
              >
                اعمال زمان تمرکز
              </button>
            </div>
          </div>

          {/* Break duration presets + manual input */}
          <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>مدت استراحت (دقیقه)</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {toFa(prefs.pomodoroBreakMins)} دق
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {BREAK_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => applyBreakMins(m)}
                  className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                    prefs.pomodoroBreakMins === m
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {toFa(m)}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={45}
                value={customBreakInput}
                onChange={(e) => {
                  setCustomBreakInput(e.target.value);
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 1 && n <= 45) applyBreakMins(n);
                }}
                dir="ltr"
                data-testid="pomodoro-break-input"
                className="w-16 mr-auto px-2 py-1 rounded-lg text-xs bg-[var(--bg-page)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-center"
              />
            </div>
          </div>

          {/* Sound toggle + Reset */}
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => updatePrefs({ pomodoroSound: !prefs.pomodoroSound })}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {prefs.pomodoroSound ? (
                <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              )}
              <span>اعلان صوتی: {prefs.pomodoroSound ? 'روشن' : 'خاموش'}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 text-xs text-[var(--accent-text)] hover:underline"
            >
              <RotateCcw className="w-3 h-3" /> ریست
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
