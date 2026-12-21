import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { timerElapsedMs } from '../domain/engine';
import type { Locale, PublicStagePayload, TimerState } from '../domain/types';
import { createTranslator } from '../i18n';
import { guessLocale, PUBLIC_STAGE_KEY, readStagePayload, STAGE_CHANNEL, type StageMessage } from '../stage';
import { BrandMark, IconDownload, IconExpand, IconEye, IconLock, IconMonitor, IconTrash } from './Icons';

interface ProjectorViewProps {
  /** Single-screen mode renders from the live state passed by the teacher session. */
  singleScreen?: boolean;
  livePayload?: PublicStagePayload | null;
  locale?: Locale;
  onExitStage?: () => void;
}

function emptyTimer(): TimerState {
  return { durationSeconds: 0, elapsedMs: 0, running: false, startedAtMono: null };
}

function remainingMs(timer: TimerState, now: number): number {
  const duration = timer.durationSeconds * 1000;
  return Math.max(0, duration - timerElapsedMs(timer, now));
}

/**
 * The projector route. In a separate window it listens only to the sanitised
 * public payload (BroadcastChannel plus a sanitised localStorage mirror). It
 * never opens IndexedDB and never receives the roster or private history.
 */
export function ProjectorView({ singleScreen = false, livePayload = null, locale, onExitStage }: ProjectorViewProps) {
  const [external, setExternal] = useState<PublicStagePayload | null>(() => (singleScreen ? livePayload : readStagePayload()));
  const [disconnected, setDisconnected] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const [now, setNow] = useState(() => performance.timeOrigin + performance.now());
  const openerRef = useRef<Window | null>(typeof window !== 'undefined' ? window.opener : null);

  useEffect(() => {
    if (!singleScreen) return;
    setExternal(livePayload);
    setDisconnected(false);
  }, [singleScreen, livePayload]);

  useEffect(() => {
    if (singleScreen || typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(STAGE_CHANNEL);
      channel.onmessage = (event: MessageEvent<StageMessage>) => {
        const data = event.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'clear') {
          setExternal(null);
          return;
        }
        if (data.type === 'payload' && data.payload && data.payload.sessionId) {
          const payload = data.payload;
          // The payload already passed validation in the sender; validate shape again before rendering.
          if (typeof payload.displayName === 'string' && typeof payload.sessionId === 'string') {
            setExternal(payload);
            setDisconnected(false);
          }
        }
      };
    } catch {
      // BroadcastChannel is optional; the storage event and initial sanitised payload still work.
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PUBLIC_STAGE_KEY) return;
      setExternal(readStagePayload());
      setDisconnected(false);
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      channel?.close();
    };
  }, [singleScreen]);

  // If this window was opened by a teacher window that has since closed, clear
  // the stage instead of leaving a stale name on the projector.
  useEffect(() => {
    if (singleScreen) return;
    const opener = openerRef.current;
    if (!opener) return;
    const timer = window.setInterval(() => {
      try {
        if (opener.closed) {
          setExternal(null);
          setDisconnected(true);
        }
      } catch {
        // Cross-origin opener access can throw; keep the last sanitised content.
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [singleScreen]);

  const payload = singleScreen ? livePayload : external;
  const effectiveLocale: Locale = payload?.locale ?? locale ?? guessLocale();
  const t = useMemo(() => createTranslator(effectiveLocale), [effectiveLocale]);
  const timer = payload?.timer ?? emptyTimer();
  const running = Boolean(payload && timer.durationSeconds > 0 && timer.running);

  useEffect(() => {
    if (!running) return;
    setNow(performance.timeOrigin + performance.now());
    const id = window.setInterval(() => setNow(performance.timeOrigin + performance.now()), 200);
    return () => window.clearInterval(id);
  }, [running, timer.startedAtMono]);

  const requestFullscreen = useCallback(async () => {
    setFullscreenError(false);
    try {
      if (typeof document.documentElement.requestFullscreen !== 'function') {
        setFullscreenError(true);
        return;
      }
      await document.documentElement.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }, []);

  const exitStage = useCallback(() => {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      void document.exitFullscreen().catch(() => undefined);
    }
    onExitStage?.();
  }, [onExitStage]);

  useEffect(() => {
    if (!singleScreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        exitStage();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [singleScreen, exitStage]);

  const hasSelection = Boolean(payload?.hasSelection && payload.displayName);
  const nameLength = Array.from(payload?.displayName ?? '').length;
  const nameClass = nameLength > 28 ? 'stage-name name-xlong' : nameLength > 14 ? 'stage-name name-long' : 'stage-name';
  const durationMs = timer.durationSeconds * 1000;
  const remaining = remainingMs(timer, now);
  const elapsedPct = durationMs > 0 ? Math.min(100, Math.max(0, ((durationMs - remaining) / durationMs) * 100)) : 0;
  const remainingSeconds = Math.ceil(remaining / 1000);
  const timerDone = durationMs > 0 && remaining <= 0;
  const timerLabel = timerDone
    ? t('timerDone')
    : timer.running
      ? t('timerRemaining', { seconds: remainingSeconds })
      : t('timerPaused', { seconds: remainingSeconds });
  const committed = Boolean(payload?.selectionKey.startsWith('c:') && hasSelection);
  const progress = payload?.progress;

  return (
    <div className={`stage-shell${singleScreen ? ' stage-single' : ''}`} data-testid="projector-view">
      <header className="stage-top">
        <div className="stage-brand">
          <BrandMark size={34} />
          <span>Spotlight</span>
          <span className="stage-badge">{t('projectorView')}</span>
        </div>
        <div className="stage-actions">
          {!singleScreen ? (
            <button type="button" className="stage-ghost-button" onClick={() => void requestFullscreen()}>
              <IconExpand size={18} /> {t('enterFullscreen')}
            </button>
          ) : (
            <button type="button" className="stage-ghost-button" onClick={exitStage}>
              {t('exitStage')}
            </button>
          )}
        </div>
      </header>

      {fullscreenError ? (
        <p className="stage-toast" role="status">
          {t('fullscreenUnsupported')}
        </p>
      ) : null}

      {!singleScreen && disconnected ? (
        <div className="stage-offline" role="status">
          <IconLock size={26} />
          <p>{t('projectorNoSession')}</p>
        </div>
      ) : null}

      <main className="stage-main" aria-label={t('stageLabel')}>
        {hasSelection ? (
          <>
            <div className="stage-beam" aria-hidden="true">
              <span className="beam-cone" />
              <span className="beam-stage-ring" />
              <span className="beam-stage-core" />
            </div>
            <div className="stage-content" key={`${payload?.selectionKey}-${payload?.revision}`}>
              <p className="stage-kicker">{t('projectorNext')}</p>
              <h1 className={nameClass} data-testid="projector-name">
                {payload?.displayName}
              </h1>
              {payload?.question ? (
                <div className="stage-question">
                  <span>{t('projectorQuestion')}</span>
                  <p>{payload.question}</p>
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <div className="stage-content stage-neutral">
            <BrandMark size={54} />
            <h1 className="stage-ready-title" data-testid="projector-name">
              {t('projectorReady')}
            </h1>
            <p className="stage-ready-sub">{disconnected ? t('projectorNoSession') : t('projectorWaiting')}</p>
            {payload?.question ? (
              <div className="stage-question">
                <span>{t('projectorQuestion')}</span>
                <p>{payload.question}</p>
              </div>
            ) : null}
          </div>
        )}
      </main>

      <footer className="stage-bottom">
        {progress ? (
          <p className="stage-progress-text">
            {progress.target > 1
              ? t('projectorReachedGoal', { current: progress.current, eligible: progress.eligibleCount })
              : t('projectorProgress', { current: progress.current, eligible: progress.eligibleCount })}
          </p>
        ) : (
          <span />
        )}
        {durationMs > 0 ? (
          <div className={`stage-timer${timerDone ? ' is-done' : ''}`} role="timer" aria-live="off">
            <span className="stage-timer-value">{remainingSeconds}s</span>
            <div className="stage-timer-track" aria-hidden="true">
              <span style={{ width: `${elapsedPct}%` }} />
            </div>
            <span className="stage-timer-label">{timerLabel}</span>
          </div>
        ) : null}
      </footer>

      {/* Polite live region changes only after a committed invitation, never for a pending draw. */}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true" data-testid="projector-live">
        {committed && payload ? t('outcomeRecorded', { name: payload.displayName }) : ''}
      </div>
    </div>
  );
}
