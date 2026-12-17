import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { logPomodoroMinutes } from '../db/appDb';
import { toFa } from '../utils/bidi';

const FOCUS_SECONDS = 25 * 60;
const BREAK_SECONDS = 5 * 60;

export default function PomodoroWidget() {
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(FOCUS_SECONDS);
  const [running, setRunning] = useState(false);
  const elapsedFocusSecRef = useRef(0);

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
        // Persist smoothly every 60 seconds of active focus so progress is never lost
        if (elapsedFocusSecRef.current >= 60) {
          flushStudySeconds(false);
        }
      }
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (phase === 'focus') {
            flushStudySeconds(true);
            setPhase('break');
            return BREAK_SECONDS;
          }
          setPhase('focus');
          return FOCUS_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [running, phase]);

  // Flush any elapsed focus time on unmount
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
    setSecondsLeft(phase === 'focus' ? FOCUS_SECONDS : BREAK_SECONDS);
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${toFa(String(mins).padStart(2, '0'))}:${toFa(String(secs).padStart(2, '0'))}`;

  return (
    <div
      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs transition-colors ${
        running
          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent-text)]'
          : 'bg-[var(--bg-subtle)]/75 border-[var(--border-subtle)] text-[var(--text-secondary)]'
      }`}
      data-testid="pomodoro-widget"
    >
      <Timer className="w-3.5 h-3.5 shrink-0 opacity-80" />
      <span className="font-mono text-[12px] min-w-[40px] text-center" dir="ltr" data-testid="pomodoro-clock">
        {formatted}
      </span>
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
      {(running || secondsLeft !== (phase === 'focus' ? FOCUS_SECONDS : BREAK_SECONDS)) && (
        <button
          type="button"
          onClick={handleReset}
          className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
          title="ریست تایمر"
          aria-label="ریست تایمر"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}
