import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  buildPublicPayload,
  cancelDraw,
  commitOutcome,
  coverage,
  createSession,
  displayNameFor,
  eligible,
  labelCollisions,
  markEnded,
  pauseTimer,
  pauseTimerIfRunning,
  proposeDraw,
  reshuffle,
  resetTimer,
  rosterInOrder,
  setMode,
  startNewCycle,
  startTimer,
  syncSessionWithClass,
  timerElapsedMs,
  undo,
  updateEligibility,
  updateSettings,
} from './domain/engine';
import { validateSession } from './domain/validator';
import { createDemoClass } from './domain/demo';
import { createClassFromNames, defaultAliasPrefix, pupilsFromParsed, parseRosterText, seatLabel, buildAggregateCsv, buildNamedCsv, safeTitleForFile } from './domain/csv';
import { createBackup, remapBackupForMerge, validateBackup } from './domain/backup';
import { buildHistoryRecord } from './domain/history';
import { addSkill, removeSkill, setSkillRating, skillAverage, type SkillRating } from './domain/skills';
import { MAX_CLASS_TITLE, MAX_CLASSES, MAX_PUPILS, MAX_QUESTION } from './domain/constants';
import { clampText, newId, nowIso } from './domain/ids';
import type { AppSettings, BackupFile, ClassRoom, HistoryRecord, Locale, Outcome, PublicStagePayload, Pupil, SelectionMode, Session, Skill } from './domain/types';
import { createTranslator, dateFormatter, numberFormatter, type Translate } from './i18n';
import { DEFAULT_SELECTION_SETTINGS } from './domain/engine';
import { describeStorageError, SessionConflictError, SpotlightRepository } from './storage/db';
import { nowMono, openProjectorWindow, PUBLIC_STAGE_KEY, STAGE_CHANNEL, writeStagePayload } from './stage';
import { BrandMark, IconArrowLeft, IconChart, IconCheck, IconChevron, IconClasses, IconClock, IconClose, IconDownload, IconEye, IconHistory, IconLock, IconMonitor, IconPlus, IconSession, IconSettings, IconShield, IconSpark, IconTrash, IconUsers } from './components/Icons';
import { ImportModal } from './components/ImportModal';
import { Modal } from './components/Modal';
import { ProjectorView } from './components/ProjectorView';

const HISTORY_LIMITS = [10, 25, 50, 100, 250];
const RELEASE = 'https://github.com/purysho/Spotlight/releases/latest/download';
const DOWNLOADS = [
  { key: 'downloadWindows', file: 'Spotlight-Windows-x64-Setup.exe' },
  { key: 'downloadMacArm', file: 'Spotlight-macOS-arm64.dmg' },
  { key: 'downloadMacIntel', file: 'Spotlight-macOS-x64.dmg' },
  { key: 'downloadLinuxAppImage', file: 'Spotlight-Linux-x64.AppImage' },
  { key: 'downloadLinuxDeb', file: 'Spotlight-Linux-x64.deb' },
  { key: 'checksums', file: 'SHA256SUMS.txt' },
] as const;

type Route = { name: 'classes' | 'session' | 'history' | 'settings' | 'projector' } | { name: 'class'; id: string };
function readRoute(): Route {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'projector') return { name: 'projector' };
  if (hash === 'session') return { name: 'session' };
  if (hash === 'history') return { name: 'history' };
  if (hash === 'settings') return { name: 'settings' };
  if (hash.startsWith('class/')) return { name: 'class', id: decodeURIComponent(hash.slice(6)) };
  return { name: 'classes' };
}
function navigate(hash: string) {
  if (window.location.hash !== `#/${hash}`) window.location.hash = `#/${hash}`;
}
function downloadText(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function errorKey(reason: string): Parameters<Translate>[0] {
  const map: Record<string, Parameters<Translate>[0]> = {
    pending: 'actionPending', inactive: 'actionInactive', 'no-eligible': 'actionNoEligible', 'cycle-complete': 'actionCycleComplete',
    'teacher-required': 'actionTeacherRequired', 'not-eligible': 'actionNotEligible', 'unknown-pupil': 'actionUnknownPupil',
    'no-pending': 'actionNoPending', 'nothing-to-undo': 'actionNothingUndo', 'invalid-settings': 'actionInvalidSettings',
    'timer-running': 'actionTimerRunning', 'timer-off': 'actionTimerOff', 'invalid-seed': 'actionInvalidSeed',
  };
  return map[reason] ?? 'actionGeneric';
}

export function App() {
  const [repo, setRepo] = useState<SpotlightRepository | null>(null);
  const repoRef = useRef<SpotlightRepository | null>(null);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>({ locale: 'en-GB', theme: 'system', historyOptIn: false, historyLimit: 25, complexMode: false });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const failedRef = useRef<{ next: Session; base: number } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [route, setRoute] = useState<Route>(() => readRoute());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [importTarget, setImportTarget] = useState<'create' | { cls: ClassRoom } | null>(null);
  const [projectorPrompt, setProjectorPrompt] = useState<string | null>(null);

  const t = useMemo(() => createTranslator(settings.locale), [settings.locale]);
  const isProjector = route.name === 'projector';

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const repository = await SpotlightRepository.open();
        if (cancelled) { repository.close(); return; }
        repoRef.current = repository;
        setRepo(repository);
        const library = await repository.loadLibrary();
        let active = library.activeSession;
        if (active?.timer.running) {
          active = pauseTimerIfRunning(active, nowMono());
          try { await repository.saveSession(active, library.activeSession?.revision ?? active.revision - 1); } catch { /* surfaced by next save */ }
        }
        setClasses(library.classes);
        setHistory(library.history);
        setSettings(library.settings);
        setSession(active);
        sessionRef.current = active;
        setReady(true);
      } catch (error) {
        if (!cancelled) setLoadError(describeStorageError(error));
      }
    })();
    return () => { cancelled = true; repoRef.current?.close(); };
  }, []);

  // Publish only the sanitised stage payload; clear it when no session is live.
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined' && !channelRef.current) {
      try { channelRef.current = new BroadcastChannel(STAGE_CHANNEL); } catch { channelRef.current = null; }
    }
    let payload: PublicStagePayload | null = null;
    if (session && session.status === 'active') payload = buildPublicPayload(session, nowMono(), settings.locale);
    if (isProjector) return;
    writeStagePayload(payload);
    const channel = channelRef.current;
    if (channel) {
      try { channel.postMessage(payload ? { type: 'payload', payload } : { type: 'clear' }); } catch { /* non-fatal */ }
    }
  }, [session, settings.locale, isProjector]);

  useEffect(() => () => { channelRef.current?.close(); }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.lang = settings.locale === 'zh-Hans' ? 'zh-CN' : 'en-GB';
  }, [settings.locale]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const saveSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try { await repoRef.current?.saveSettings(next); } catch (error) { setSaveError(describeStorageError(error)); }
  }, [settings]);

  const applySession = useCallback(async (next: Session, base: number): Promise<boolean> => {
    if (busyRef.current) return false;
    const repository = repoRef.current;
    if (!repository || base !== (sessionRef.current?.revision ?? 0)) { setConflict(true); return false; }
    busyRef.current = true;
    setBusy(true);
    try {
      await repository.saveSession(next, base);
      sessionRef.current = next;
      setSession(next);
      setSaveError(null);
      failedRef.current = null;
      return true;
    } catch (error) {
      if (error instanceof SessionConflictError) setConflict(true);
      else {
        const message = describeStorageError(error);
        setSaveError(message);
        failedRef.current = { next, base };
      }
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const retrySave = useCallback(async () => {
    const failed = failedRef.current;
    if (!failed || !repoRef.current) return;
    busyRef.current = true;
    try {
      await repoRef.current.saveSession(failed.next, failed.base);
      sessionRef.current = failed.next;
      setSession(failed.next);
      setSaveError(null);
      failedRef.current = null;
    } catch (error) {
      if (error instanceof SessionConflictError) setConflict(true);
      else setSaveError(describeStorageError(error));
    } finally { busyRef.current = false; }
  }, []);

  const reloadSaved = useCallback(async () => {
    const repository = repoRef.current;
    if (!repository) return;
    try {
      const library = await repository.loadLibrary();
      setClasses(library.classes); setHistory(library.history); setSettings(library.settings);
      setSession(library.activeSession); sessionRef.current = library.activeSession;
      setConflict(false); setSaveError(null); failedRef.current = null;
      if (!library.activeSession && readRoute().name === 'session') navigate('classes');
    } catch (error) { setSaveError(describeStorageError(error)); }
  }, []);

  // Pause the optional timer whenever this tab is hidden, including background sleep.
  useEffect(() => {
    const onVisibility = () => {
      const current = sessionRef.current;
      if (document.visibilityState === 'hidden' && current?.timer.running) {
        const result = pauseTimer(current, nowMono());
        if (result.ok) void applySession(result.session, current.revision);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [applySession]);

  const persistClass = useCallback(async (cls: ClassRoom): Promise<boolean> => {
    const repository = repoRef.current;
    if (!repository) return false;
    try {
      await repository.saveClass(cls);
      setClasses((prev) => (prev.some((c) => c.id === cls.id) ? prev.map((c) => (c.id === cls.id ? cls : c)) : [...prev, cls]));
      const current = sessionRef.current;
      if (current && current.status === 'active' && current.classId === cls.id) {
        const synced = syncSessionWithClass(current, cls);
        if (synced.revision !== current.revision) return await applySession(synced, current.revision);
      }
      return true;
    } catch (error) {
      if (error instanceof SessionConflictError) setConflict(true);
      else setSaveError(describeStorageError(error));
      return false;
    }
  }, [applySession]);

  useEffect(() => {
    if (!repo || !ready || isProjector) return;
    if (!window.location.hash) navigate('classes');
  }, [repo, ready, isProjector]);

  if (isProjector) return <ProjectorView />;

  if (!ready) {
    return (
      <div className="loading-screen">
        <BrandMark size={64} />
        <h1>{t('appName')}</h1>
        {loadError ? (
          <div className="loading-error" role="alert">
            <h2>{t('loadingErrorTitle')}</h2><p>{t('loadingErrorBody')}</p><p className="mono">{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>{t('reload')}</button>
          </div>
        ) : <p>{t('loading')}</p>}
      </div>
    );
  }

  const activeClass = session?.status === 'active' ? classes.find((c) => c.id === session.classId) ?? null : null;

  const openDemo = async (size: 24 | 56, start: boolean) => {
    if (classes.length >= MAX_CLASSES) { setToast(t('classesLimit', { limit: MAX_CLASSES })); return; }
    const cls = createDemoClass(settings.locale, size);
    if (!(await persistClass(cls))) return;
    if (!start) { navigate(`class/${cls.id}`); return; }
    if (sessionRef.current?.status === 'active') { navigate('session'); return; }
    const fresh = createSession(cls);
    const base = sessionRef.current?.revision ?? 0;
    if (await applySession(fresh, base)) navigate('session');
  };

  const startSessionFor = async (cls: ClassRoom) => {
    if (cls.pupils.length === 0) { setToast(t('rosterEmpty')); return; }
    if (sessionRef.current?.status === 'active') { navigate('session'); return; }
    const fresh = createSession({ ...cls, title: clampText(cls.title, MAX_CLASS_TITLE).value });
    if (await applySession(fresh, sessionRef.current?.revision ?? 0)) navigate('session');
  };

  const confirmImport = async (payload: { title: string; names: string[]; aliases: Array<string | null> }) => {
    if (importTarget === 'create') {
      if (classes.length >= MAX_CLASSES) { setToast(t('classesLimit', { limit: MAX_CLASSES })); return; }
      const cls = createClassFromNames(payload.title, payload.names, payload.aliases, settings.locale);
      if (await persistClass(cls)) { setImportTarget(null); setToast(t('classCreated')); navigate(`class/${cls.id}`); }
    } else if (importTarget && typeof importTarget === 'object') {
      const cls = importTarget.cls;
      const parsed = parseRosterText(payload.names.join('\n'));
      parsed.aliases = payload.aliases;
      const result = pupilsFromParsed(parsed, settings.locale, cls.pupils);
      const next = { ...cls, pupils: [...cls.pupils, ...result.pupils].slice(0, MAX_PUPILS), updatedAt: nowIso() };
      if (await persistClass(next)) { setImportTarget(null); setToast(t('importedAdded', { count: result.pupils.length })); }
    }
  };

  const page = (() => {
    if (route.name === 'class') {
      const cls = classes.find((c) => c.id === route.id);
      if (!cls) return <ClassesView t={t} locale={settings.locale} classes={classes} session={session} onOpen={(id) => navigate(`class/${id}`)} onStart={(c) => void startSessionFor(c)} onDemo={(size, start) => void openDemo(size, start)} onNew={() => setImportTarget('create')} onResume={() => navigate('session')} />;
      return <ClassDetail key={cls.id} cls={cls} t={t} locale={settings.locale} complexMode={settings.complexMode} onPersist={persistClass} onImport={() => setImportTarget({ cls })} onStart={() => void startSessionFor(cls)} onDelete={() => { void (async () => {
        await repoRef.current?.deleteClassCascade(cls.id);
        const library = await repoRef.current?.loadLibrary();
        if (library) { setClasses(library.classes); setHistory(library.history); setSession(library.activeSession); sessionRef.current = library.activeSession; }
        setToast(t('classDeleted')); navigate('classes');
      })(); }} onComplex={() => void saveSettings({ complexMode: !settings.complexMode })} onBack={() => navigate('classes')} />;
    }
    if (route.name === 'session') {
      if (!session || session.status !== 'active') return <EmptySession t={t} onChoose={() => navigate('classes')} />;
      return <SessionView session={session} cls={activeClass} t={t} locale={settings.locale} complexMode={settings.complexMode} busy={busy} conflict={conflict} onApply={applySession} onClass={persistClass} onComplex={() => void saveSettings({ complexMode: !settings.complexMode })} historyLimit={settings.historyLimit}
        onEnd={async (keep) => {
          const current = sessionRef.current;
          if (!current) return;
          const ended = markEnded(current);
          if (!ended.ok) { setToast(t('endSessionNeedsResolved')); return; }
          const repository = repoRef.current;
          if (!repository) return;
          try {
            const record = keep ? buildHistoryRecord(ended.session) : null;
            await repository.finalizeSession(current.id, record);
            if (keep) { const kept = await repository.pruneHistory(settings.historyLimit); setHistory(kept); }
            else { const library = await repository.loadLibrary(); setHistory(library.history); }
            sessionRef.current = null; setSession(null);
            setToast(keep ? t('sessionEndedKept') : t('sessionEndedDiscarded')); navigate('classes');
          } catch (error) {
            if (error instanceof SessionConflictError) setConflict(true); else setSaveError(describeStorageError(error));
          }
        }} onNotice={setToast} onReload={reloadSaved} />;
    }
    if (route.name === 'history') {
      return <HistoryView t={t} locale={settings.locale} history={history} limit={settings.historyLimit} onDelete={async (id) => {
        const repository = repoRef.current; if (!repository) return;
        const library = await repository.loadLibrary();
        const remaining = library.history.filter((h) => h.id !== id);
        await repository.clearHistory(); await repository.mergeClasses([], remaining); setHistory(remaining);
      }} onClear={async () => { await repoRef.current?.clearHistory(); setHistory([]); setToast(t('historyCleared')); }} />;
    }
    if (route.name === 'settings') {
      return <SettingsView t={t} settings={settings} classes={classes} session={session} history={history} locale={settings.locale}
        onChange={async (patch) => {
          if (patch.theme !== undefined || patch.locale !== undefined || patch.complexMode !== undefined || patch.historyOptIn !== undefined) await saveSettings(patch);
          if (patch.historyLimit !== undefined) {
            await saveSettings({ historyLimit: patch.historyLimit });
            try { const kept = await repoRef.current?.pruneHistory(patch.historyLimit); if (kept) setHistory(kept); } catch (error) { setSaveError(describeStorageError(error)); }
          }
        }}
        onReset={async () => {
          await repoRef.current?.resetAll(); sessionRef.current = null; setSession(null); setClasses([]); setHistory([]);
          const defaults: AppSettings = { locale: settings.locale, theme: 'system', historyOptIn: false, historyLimit: 25, complexMode: false };
          setSettings(defaults); setToast(t('resetAllDone'));
        }}
        onImported={async (backup, mode) => {
          const repository = repoRef.current; if (!repository) return;
          try {
            if (mode === 'replace') {
              await repository.replaceAll(backup);
              setClasses(backup.classes); setHistory(backup.history); setSettings(backup.settings); setSession(backup.activeSession); sessionRef.current = backup.activeSession;
              setToast(t('backupImportedReplace'));
            } else {
              const remapped = remapBackupForMerge(backup);
              const combined = [...classes, ...remapped.classes].slice(0, MAX_CLASSES);
              await repository.mergeClasses(combined.slice(classes.length), remapped.history);
              setClasses(combined); setHistory([...remapped.history, ...history].sort((a, b) => b.endedAt.localeCompare(a.endedAt)));
              setToast(t('backupImportedMerge', { count: combined.length - classes.length }));
            }
          } catch (error) { setSaveError(describeStorageError(error)); }
        }}
      />;
    }
    return <ClassesView t={t} locale={settings.locale} classes={classes} session={session} onOpen={(id) => navigate(`class/${id}`)} onStart={(cls) => void startSessionFor(cls)} onDemo={(size, start) => void openDemo(size, start)} onNew={() => setImportTarget('create')} onResume={() => navigate('session')} />;
  })();

  const navItems: Array<{ id: Route['name']; hash: string; label: string; icon: ReactNode; active: boolean }> = [
    { id: 'classes', hash: 'classes', label: t('navClasses'), icon: <IconClasses />, active: route.name === 'classes' || route.name === 'class' },
    { id: 'session', hash: 'session', label: t('navSession'), icon: <IconSession />, active: route.name === 'session' },
    { id: 'history', hash: 'history', label: t('navHistory'), icon: <IconHistory />, active: route.name === 'history' },
    { id: 'settings', hash: 'settings', label: t('navSettings'), icon: <IconSettings />, active: route.name === 'settings' },
  ];

  return (
    <div className="app-frame">
      <a className="skip-link" href="#main-content">{t('skipToContent')}</a>
      <aside className="sidebar">
        <a className="brand" href="#/classes" aria-label={t('appName')}>
          <BrandMark size={44} />
          <span className="brand-copy"><strong>Spotlight</strong><span>{t('tagline')}</span></span>
        </a>
        <nav className="side-nav" aria-label={t('navMain')}>
          {navItems.map((item) => (
            <a key={item.id} href={`#/${item.hash}`} className={`nav-item${item.active ? ' is-active' : ''}`} aria-current={item.active ? 'page' : undefined}>
              {item.icon}<span>{item.label}</span>
              {item.id === 'session' && session?.status === 'active' ? <span className="live-dot" aria-label={t('activeSessionBadge')} /> : null}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="privacy-chip"><IconShield size={18} /><span>{t('privacyShort')}</span></div>
          <p>{t('offlineReady')}</p>
          <p className="version">v1.0.0 · Purysho</p>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-context">
            <span className={`status-pill${session?.status === 'active' ? ' is-live' : ''}`}>{session?.status === 'active' ? t('currentlyLive', { title: session.classTitle }) : t('noActiveSession')}</span>
          </div>
          <div className="topbar-tools">
            <label className="inline-field"><span className="visually-hidden">{t('language')}</span>
              <select value={settings.locale} onChange={(event) => void saveSettings({ locale: event.target.value as Locale })} aria-label={t('language')} data-testid="locale-select">
                <option value="en-GB">{t('languageEnglish')}</option><option value="zh-Hans">{t('languageChinese')}</option>
              </select>
            </label>
            <label className="inline-field"><span className="visually-hidden">{t('theme')}</span>
              <select value={settings.theme} onChange={(event) => void saveSettings({ theme: event.target.value as AppSettings['theme'] })} aria-label={t('theme')}>
                <option value="system">{t('themeSystem')}</option><option value="light">{t('themeLight')}</option><option value="dark">{t('themeDark')}</option>
              </select>
            </label>
          </div>
        </header>

        {saveError ? (
          <div className="banner banner-danger" role="alert"><div><strong>{t('storageErrorTitle')}</strong><p>{t('storageErrorBody', { message: saveError })}</p></div><div className="banner-actions"><button type="button" className="btn btn-small btn-primary" onClick={() => void retrySave()}>{t('retry')}</button><button type="button" className="btn btn-small btn-ghost" onClick={() => {
            const backup = createBackup(classes, session, history, settings);
            downloadText(`Spotlight-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup, null, 2), 'application/json');
          }}><IconDownload size={16} /> {t('exportBackup')}</button></div></div>
        ) : null}

        <main id="main-content" className="main-content" tabIndex={-1}>{page}</main>
        <footer className="app-footer"><span>{t('builtBy')}</span><span>{t('noAnalytics')}</span></footer>
      </div>

      <nav className="mobile-nav" aria-label={t('navMain')}>
        {navItems.map((item) => <a key={item.id} href={`#/${item.hash}`} className={`nav-item${item.active ? ' is-active' : ''}`} aria-current={item.active ? 'page' : undefined}>{item.icon}<span>{item.label}</span></a>)}
      </nav>

      {importTarget ? <ImportModal mode={importTarget === 'create' ? 'create' : 'add'} locale={settings.locale} t={t} existingPupils={importTarget === 'create' ? [] : importTarget.cls.pupils} existingTitle={importTarget === 'create' ? '' : importTarget.cls.title} onClose={() => setImportTarget(null)} onConfirm={confirmImport} /> : null}
      {toast ? <div className="toast" role="status" data-testid="toast">{toast}</div> : null}
      {projectorPrompt ? <Modal title={t('projectorTitle')} onClose={() => setProjectorPrompt(null)} closeLabel={t('close')} size="sm"><p>{projectorPrompt}</p><div className="modal-actions"><button type="button" className="btn btn-primary" onClick={() => setProjectorPrompt(null)}>{t('done')}</button></div></Modal> : null}
    </div>
  );
}

/* ------------------------------- Classes ------------------------------- */
function ClassesView({ t, classes, session, onOpen, onStart, onDemo, onNew, onResume }: { t: Translate; locale: Locale; classes: ClassRoom[]; session: Session | null; onOpen: (id: string) => void; onStart: (cls: ClassRoom) => void; onDemo: (size: 24 | 56, start: boolean) => void; onNew: () => void; onResume: () => void }) {
  const live = session?.status === 'active' ? session : null;
  const nf = numberFormatter('en-GB');
  return (
    <div className="page page-classes">
      <div className="page-heading">
        <div><p className="eyebrow">{t('privateWorkspace')}</p><h1>{t('classesTitle')}</h1><p className="lede">{t('classesIntro')}</p></div>
        <button type="button" className="btn btn-primary" onClick={onNew}><IconPlus size={18} /> {t('newClass')}</button>
      </div>

      {live ? <div className="live-banner"><span className="live-pulse" aria-hidden="true" /><div><strong>{t('classLiveHere')}</strong><span>{live.classTitle} · {nf.format(live.events.length)} {t('totalInvitations', { count: live.events.length })}</span></div><button type="button" className="btn btn-dark btn-small" onClick={onResume}>{t('goToLiveSession')} <IconChevron size={16} /></button></div> : null}

      {classes.length === 0 ? (
        <section className="empty-hero">
          <div className="empty-hero-mark"><BrandMark size={76} /></div>
          <p className="eyebrow">{t('chooseDemoSize')}</p>
          <h2>{t('classesEmptyTitle')}</h2><p>{t('classesEmptyBody')}</p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary btn-large" onClick={() => onDemo(24, true)} data-testid="open-demo-24"><IconSpark size={20} /> {t('openDemo24')}</button>
            <button type="button" className="btn btn-secondary" onClick={() => onDemo(56, true)} data-testid="open-demo-56">{t('openDemo56')}</button>
          </div>
          <ul className="onboarding-points"><li><IconCheck size={18} />{t('onboardingPoint1')}</li><li><IconCheck size={18} />{t('onboardingPoint2')}</li><li><IconCheck size={18} />{t('onboardingPoint3')}</li></ul>
        </section>
      ) : (
        <>
          <div className="class-grid">
            {classes.map((cls) => {
              const isLive = live?.classId === cls.id;
              return (
                <article key={cls.id} className={`class-card${isLive ? ' is-live' : ''}`}>
                  <div className="class-card-top"><span className="class-monogram" aria-hidden="true">{Array.from(cls.title.trim())[0] ?? 'S'}</span>{isLive ? <span className="tag tag-live">{t('activeSessionBadge')}</span> : null}</div>
                  <h2>{cls.title}</h2>
                  <p className="class-meta">{t('classPupilCount', { count: cls.pupils.length })} · {t('classSkillCount', { count: cls.skills.length })}</p>
                  <div className="class-card-actions">
                    {isLive ? <button type="button" className="btn btn-primary btn-small" onClick={onResume}>{t('resumeSession')}</button> : <button type="button" className="btn btn-primary btn-small" onClick={() => onStart(cls)} disabled={cls.pupils.length === 0}>{t('startSession')}</button>}
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => onOpen(cls.id)}>{t('openClass')} <IconChevron size={16} /></button>
                  </div>
                </article>
              );
            })}
            <button type="button" className="class-card class-card-add" onClick={onNew}><span className="add-circle"><IconPlus size={22} /></span><strong>{t('newClass')}</strong></button>
          </div>
          <div className="demo-strip"><div><strong>{t('chooseDemoSize')}</strong><p>{t('classesEmptyBody')}</p></div><div className="demo-actions"><button type="button" className="btn btn-secondary btn-small" onClick={() => onDemo(24, false)}>{t('openDemo24')}</button><button type="button" className="btn btn-secondary btn-small" onClick={() => onDemo(56, false)}>{t('openDemo56')}</button></div></div>
        </>
      )}
      <section className="promise-grid">
        <div className="promise"><span className="promise-icon"><IconShield /></span><h3>{t('privacyShort')}</h3><p>{t('storageNote')}</p></div>
        <div className="promise"><span className="promise-icon"><IconUsers /></span><h3>{t('complexMode')}</h3><p>{t('skillsIntro')}</p></div>
        <div className="promise"><span className="promise-icon"><IconSession /></span><h3>{t('projectorTitle')}</h3><p>{t('projectorHelp')}</p></div>
      </section>
    </div>
  );
}

/* ------------------------------ Class detail --------------------------- */
function ClassDetail({ cls, t, locale, complexMode, onPersist, onImport, onStart, onDelete, onComplex, onBack }: { cls: ClassRoom; t: Translate; locale: Locale; complexMode: boolean; onPersist: (cls: ClassRoom) => Promise<boolean>; onImport: () => void; onStart: () => void; onDelete: () => void; onComplex: () => void; onBack: () => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(cls.title);
  const [pupils, setPupils] = useState<Pupil[]>(cls.pupils);
  const [newName, setNewName] = useState(''); const [newAlias, setNewAlias] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmSkill, setConfirmSkill] = useState<Skill | null>(null);
  const [skillName, setSkillName] = useState('');
  const [skillError, setSkillError] = useState<string | null>(null);
  const nf = numberFormatter(locale);

  useEffect(() => { setTitle(cls.title); setPupils(cls.pupils); }, [cls]);
  function resetEdit() { setTitle(cls.title); setPupils(cls.pupils); setEditing(false); setFormError(null); }
  function addPupil() {
    const name = clampText(newName.trim(), 80).value;
    if (!name) return;
    if (pupils.length >= MAX_PUPILS) { setFormError(t('rosterTooMany')); return; }
    let alias = clampText(newAlias.trim(), 80).value;
    if (!alias) {
      let bump = pupils.length;
      do { alias = seatLabel(defaultAliasPrefix(locale), bump, Math.max(24, bump + 1)); bump += 1; } while (pupils.some((p) => p.alias === alias));
    }
    setPupils([...pupils, { id: newId(), displayName: name, alias, enabled: true }]); setNewName(''); setNewAlias(''); setFormError(null);
  }
  async function saveRoster() {
    const cleanTitle = clampText(title.trim(), 100).value;
    if (!cleanTitle) { setFormError(t('titleRequired')); return; }
    const cleanPupils = pupils.map((p) => ({ ...p, displayName: p.displayName.trim(), alias: p.alias.trim() }));
    if (cleanPupils.some((p) => !p.displayName)) { setFormError(t('rosterNeedsName')); return; }
    if (new Set(cleanPupils.map((p) => p.alias)).size !== cleanPupils.length || cleanPupils.some((p) => !p.alias)) { setFormError(t('rosterNeedsUniqueAlias')); return; }
    if (cleanPupils.length > MAX_PUPILS) { setFormError(t('rosterTooMany')); return; }
    const ok = await onPersist({ ...cls, title: cleanTitle, pupils: cleanPupils, updatedAt: nowIso() });
    if (ok) { setEditing(false); setFormError(null); }
  }
  async function addNewSkill() {
    const result = addSkill(cls, skillName);
    if (result.error) { setSkillError(result.error === 'empty' ? t('skillNameEmpty') : result.error === 'duplicate' ? t('skillNameDuplicate') : result.error === 'limit' ? t('skillLimit') : t('skillNameTooLong')); return; }
    if (await onPersist(result.class)) { setSkillName(''); setSkillError(null); }
  }
  async function rate(pupilId: string, skillId: string, value: number) { await onPersist(setSkillRating(cls, pupilId, skillId, value)); }

  return (
    <div className="page page-class">
      <button type="button" className="back-link" onClick={onBack}><IconArrowLeft size={18} /> {t('classDetailBack')}</button>
      <div className="page-heading">
        <div><p className="eyebrow">{t('openClass')}</p><h1>{cls.title}</h1><p className="lede">{t('classPupilCount', { count: cls.pupils.length })} · {t('classSkillCount', { count: cls.skills.length })}</p></div>
        <div className="heading-actions"><button type="button" className="btn btn-secondary" onClick={onImport}><IconPlus size={18} /> {t('importNames')}</button><button type="button" className="btn btn-primary" onClick={onStart} disabled={editing || cls.pupils.length === 0}><IconSession size={18} /> {t('startSession')}</button></div>
      </div>

      <div className="detail-grid">
        <section className="panel roster-panel">
          <div className="panel-head"><div><h2>{t('roster')}</h2><p>{t('rosterHelp')}</p></div>{!editing ? <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditing(true)}>{t('edit')}</button> : null}</div>
          {editing ? (
            <div className="roster-edit">
              <label className="field"><span>{t('classTitleLabel')}</span><input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} /></label>
              <div className="roster-rows">
                {pupils.map((pupil, index) => (
                  <div className="roster-edit-row" key={pupil.id}>
                    <span className="row-number">{index + 1}</span>
                    <label className="visually-hidden" htmlFor={`name-${pupil.id}`}>{t('displayNameLabel')}</label>
                    <input id={`name-${pupil.id}`} value={pupil.displayName} maxLength={80} onChange={(e) => setPupils(pupils.map((p) => p.id === pupil.id ? { ...p, displayName: e.target.value } : p))} />
                    <label className="visually-hidden" htmlFor={`alias-${pupil.id}`}>{t('seatLabel')}</label>
                    <input id={`alias-${pupil.id}`} className="alias-input" value={pupil.alias} maxLength={80} onChange={(e) => setPupils(pupils.map((p) => p.id === pupil.id ? { ...p, alias: e.target.value } : p))} />
                    <label className="check-inline"><input type="checkbox" checked={pupil.enabled} onChange={(e) => setPupils(pupils.map((p) => p.id === pupil.id ? { ...p, enabled: e.target.checked } : p))} /><span>{t('includedInSession')}</span></label>
                    <button type="button" className="icon-button danger" aria-label={t('removePupil', { name: pupil.displayName })} onClick={() => setPupils(pupils.filter((p) => p.id !== pupil.id))}><IconTrash size={18} /></button>
                  </div>
                ))}
              </div>
              <div className="add-pupil-row">
                <label className="field"><span>{t('newPupilName')}</span><input value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPupil(); } }} /></label>
                <label className="field"><span>{t('newPupilAlias')}</span><input value={newAlias} maxLength={80} placeholder={t('aliasAuto')} onChange={(e) => setNewAlias(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPupil(); } }} /></label>
                <button type="button" className="btn btn-secondary" onClick={addPupil} disabled={!newName.trim() || pupils.length >= MAX_PUPILS}><IconPlus size={18} /> {t('addPupil')}</button>
              </div>
              {formError ? <p className="form-error" role="alert">{formError}</p> : null}
              <div className="form-actions"><button type="button" className="btn btn-primary" onClick={() => void saveRoster()}>{t('saveRoster')}</button><button type="button" className="btn btn-ghost" onClick={resetEdit}>{t('discardChanges')}</button></div>
            </div>
          ) : (
            <div className="roster-table-wrap"><table className="data-table roster-table"><thead><tr><th>#</th><th>{t('displayNameLabel')}</th><th>{t('seatLabel')}</th><th>{t('includedInSession')}</th></tr></thead><tbody>
              {cls.pupils.map((pupil, index) => <tr key={pupil.id}><td className="muted">{index + 1}</td><td>{pupil.displayName}</td><td><span className="seat-chip">{pupil.alias}</span></td><td>{pupil.enabled ? t('yes') : t('no')}</td></tr>)}
            </tbody></table></div>
          )}
        </section>

        <div className="detail-side">
          <section className="panel privacy-panel"><span className="promise-icon"><IconShield /></span><h2>{t('projectorTitle')}</h2><p>{t('projectorHelp')}</p><div className="download-list compact">
            {DOWNLOADS.map((d) => <a key={d.file} href={`${RELEASE}/${d.file}`} target="_blank" rel="noreferrer" className="download-row"><IconDownload size={16} /><span>{t(d.key)}</span><span className="pending-tag">{t('downloadUnavailable')}</span></a>)}
          </div><p className="fine-print">{t('downloadPending')}</p></section>
          <section className="panel danger-panel"><h2>{t('deleteClass')}</h2><p>{t('deleteClassBody', { title: cls.title })}</p><button type="button" className="btn btn-danger-outline btn-small" onClick={() => setConfirmDelete(true)}><IconTrash size={16} /> {t('deleteClass')}</button></section>
        </div>
      </div>

      <section className="panel skills-panel">
        <div className="panel-head"><div><p className="eyebrow">{t('complexMode')}</p><h2>{t('skillsTitle')}</h2><p>{t('skillsIntro')}</p></div><button type="button" className={`switch${complexMode ? ' is-on' : ''}`} role="switch" aria-checked={complexMode} onClick={onComplex}><span className="switch-track"><span /></span><span>{complexMode ? t('complexModeOn') : t('complexModeOff')}</span></button></div>
        {!complexMode ? <p className="empty-note">{t('complexModeHelp')}</p> : (
          <>
            <div className="skill-add-row"><label className="field"><span>{t('skillName')}</span><input value={skillName} maxLength={60} onChange={(e) => setSkillName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addNewSkill(); } }} /></label><button type="button" className="btn btn-secondary" onClick={() => void addNewSkill()}><IconPlus size={18} /> {t('addSkill')}</button></div>
            {skillError ? <p className="form-error" role="alert">{skillError}</p> : null}
            {cls.skills.length === 0 ? <p className="empty-note">{t('noSkills')}</p> : (
              <>
                <div className="skill-summary-row">{cls.skills.map((skill) => { const avg = skillAverage(cls, skill.id); return <div className="skill-summary" key={skill.id}><strong>{skill.name}</strong><span>{avg === null ? t('skillAverage', { average: t('notAssessedShort') }) : t('skillAverage', { average: nf.format(avg) })}</span><button type="button" className="icon-button danger" aria-label={t('removeSkill', { name: skill.name })} onClick={() => setConfirmSkill(skill)}><IconTrash size={16} /></button></div>; })}</div>
                <p className="field-hint">{t('assessedCount', { assessed: Object.values(cls.skillRatings).filter((r) => Object.keys(r).length > 0).length, total: cls.pupils.length })} · {t('skillMatrixHelp')}</p>
                <div className="skill-table-wrap"><table className="data-table skill-table"><thead><tr><th>{t('pupilColumn')}</th>{cls.skills.map((skill) => <th key={skill.id}>{skill.name}</th>)}<th>{t('averageColumn')}</th></tr></thead><tbody>
                  {cls.pupils.map((pupil) => { const ratings = cls.skillRatings[pupil.id] ?? {}; const values = Object.values(ratings); const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null; return <tr key={pupil.id}><th scope="row"><span className="skill-pupil-name">{pupil.displayName}</span><span className="muted small">{pupil.alias}</span></th>{cls.skills.map((skill) => <td key={skill.id}><label className="visually-hidden" htmlFor={`rate-${pupil.id}-${skill.id}`}>{t('ratingShort', { pupil: pupil.displayName, skill: skill.name })}</label><select id={`rate-${pupil.id}-${skill.id}`} className={`rating-select rating-${ratings[skill.id] ?? 0}`} value={ratings[skill.id] ?? 0} onChange={(e) => void rate(pupil.id, skill.id, Number(e.target.value))}><option value={0}>{t('ratingNone')}</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{t(`rating${n}` as 'rating1')}</option>)}</select></td>)}<td className="avg-cell">{avg === null ? t('notAssessedShort') : nf.format(avg)}</td></tr>; })}
                </tbody></table></div>
              </>
            )}
          </>
        )}
      </section>

      {confirmDelete ? <Modal title={t('deleteClassTitle')} onClose={() => setConfirmDelete(false)} closeLabel={t('close')} size="sm"><p>{t('deleteClassBody', { title: cls.title })}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-danger" onClick={onDelete}>{t('deleteClassConfirm')}</button></div></Modal> : null}
      {confirmSkill ? <Modal title={t('removeSkillTitle', { name: confirmSkill.name })} onClose={() => setConfirmSkill(null)} closeLabel={t('close')} size="sm"><p>{t('removeSkillBody', { name: confirmSkill.name })}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setConfirmSkill(null)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-danger" onClick={() => { void onPersist(removeSkill(cls, confirmSkill.id)); setConfirmSkill(null); }}>{t('removeSkillConfirm')}</button></div></Modal> : null}
    </div>
  );
}

/* ------------------------------- Session ------------------------------- */
function EmptySession({ t, onChoose }: { t: Translate; onChoose: () => void }) {
  return <div className="page"><section className="empty-hero"><div className="empty-hero-mark"><IconSession size={46} /></div><h1>{t('noSessionTitle')}</h1><p>{t('noSessionBody')}</p><button type="button" className="btn btn-primary btn-large" onClick={onChoose}>{t('chooseClass')}</button></section></div>;
}

interface SessionViewProps {
  session: Session; cls: ClassRoom | null; t: Translate; locale: Locale; complexMode: boolean; busy: boolean; conflict: boolean; historyLimit: number;
  onApply: (next: Session, base: number) => Promise<boolean>; onClass: (cls: ClassRoom) => Promise<boolean>; onComplex: () => void; onNotice: (message: string) => void; onReload: () => void;
  onEnd: (keep: boolean) => Promise<void>;
}
const MODES: SelectionMode[] = ['balanced', 'shuffle', 'random', 'teacher'];
function modeKey(mode: SelectionMode): 'modeBalanced' | 'modeShuffle' | 'modeRandom' | 'modeTeacher' { return `mode${mode.charAt(0).toUpperCase()}${mode.slice(1)}` as 'modeBalanced'; }
function modeExplainKey(mode: SelectionMode): 'modeBalancedExplain' | 'modeShuffleExplain' | 'modeRandomExplain' | 'modeTeacherExplain' { return `${modeKey(mode)}Explain` as 'modeBalancedExplain'; }
function outcomeKey(kind: Outcome): 'eventInvited' | 'eventAnswered' | 'eventPass' { return kind === 'invited' ? 'eventInvited' : kind === 'answered' ? 'eventAnswered' : 'eventPass'; }

function SessionView({ session, cls, t, locale, complexMode, busy, conflict, historyLimit, onApply, onClass, onComplex, onNotice, onReload, onEnd }: SessionViewProps) {
  const [screenMode, setScreenMode] = useState<'teacher' | 'neutral' | 'stage'>('teacher');
  const [modeConfirm, setModeConfirm] = useState<SelectionMode | null>(null);
  const [endOpen, setEndOpen] = useState(false);
  const [keepHistory, setKeepHistory] = useState(false);
  const [namedOpen, setNamedOpen] = useState(false);
  const [question, setQuestion] = useState(session.settings.question);
  const [search, setSearch] = useState('');
  const [seedInput, setSeedInput] = useState(String(session.seed));
  const [seedError, setSeedError] = useState(false);
  const [timerInput, setTimerInput] = useState(session.settings.timerSeconds > 0 ? String(session.settings.timerSeconds) : '60');
  const [timerError, setTimerError] = useState(false);
  const [now, setNow] = useState(() => nowMono());
  const [actionError, setActionError] = useState<string | null>(null);
  const [stageNotice, setStageNotice] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const nf = numberFormatter(locale); const df = useMemo(() => dateFormatter(locale), [locale]);

  useEffect(() => { setQuestion(session.settings.question); }, [session.settings.question]);
  useEffect(() => { setSeedInput(String(session.seed)); }, [session.seed]);
  useEffect(() => { if (document.fullscreenElement && screenMode !== 'stage' && typeof document.exitFullscreen === 'function') void document.exitFullscreen().catch(() => undefined); }, [screenMode]);
  useEffect(() => { if (!session.timer.running) return; setNow(performance.timeOrigin + performance.now()); const id = window.setInterval(() => setNow(performance.timeOrigin + performance.now()), 250); return () => window.clearInterval(id); }, [session.timer.running, session.timer.startedAtMono]);

  const eligibleList = useMemo(() => eligible(session), [session]);
  const total = session.rosterSnapshot.length;
  const cov = coverage(session);
  const collisions = useMemo(() => labelCollisions(session), [session]);
  const stagePayload = useMemo(() => buildPublicPayload(session, nowMono(), locale), [session, locale]);
  const pendingEntry = session.pending ? session.rosterSnapshot.find((e) => e.id === session.pending?.pupilId) : null;
  const pendingName = pendingEntry ? displayNameFor(session, pendingEntry) : '';
  const lastEntry = session.lastInvitedId ? session.rosterSnapshot.find((e) => e.id === session.lastInvitedId) : null;
  const lastEntryEligible = lastEntry ? eligibleList.some((e) => e.id === lastEntry.id) : false;
  const lastEntryCount = lastEntry ? session.counts[lastEntry.id] ?? 0 : 0;
  const cycleComplete = session.mode === 'shuffle' && !session.pending && session.bag.length === 0 && eligibleList.length > 0;

  async function runResult(result: { ok: boolean; session?: Session; reason?: string }): Promise<boolean> {
    if (!result.ok || !result.session) { setActionError(t(errorKey(result.reason ?? 'generic'))); return false; }
    setActionError(null);
    return onApply(result.session, session.revision);
  }
  async function draw(teacherPupilId?: string) {
    if (busy || conflict || session.pending) return;
    const result = proposeDraw(session, teacherPupilId);
    if (result.ok) { setActionError(null); await onApply(result.session, session.revision); } else setActionError(t(errorKey(result.reason)));
  }
  function onStageKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.code !== 'Space' || event.repeat) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
    if (screenMode !== 'teacher' || session.pending || conflict || busy || readingOnly(session)) return;
    event.preventDefault();
    void draw();
  }
  function readingOnly(s: Session) { return s.status !== 'active'; }
  async function openProjector() {
    if (collisions.length > 0) { setStageNotice(t('aliasCollisionShort')); return; }
    writeStagePayload(stagePayload);
    const result = openProjectorWindow();
    setStageNotice(!result.supported || !result.opened ? t('projectorOpened') : null);
    if (!result.supported) setStageNotice(t('projectorUnsupported'));
  }
  async function enterSingleStage() {
    if (collisions.length > 0) { setStageNotice(t('aliasCollisionShort')); return; }
    setStageNotice(null);
    setScreenMode('stage');
    try { if (typeof document.documentElement.requestFullscreen === 'function') await document.documentElement.requestFullscreen(); } catch { /* stage still works without fullscreen */ }
  }
  async function onSkillRating(pupilId: string, skillId: string, value: number) {
    if (!cls) return;
    if (await onClass(setSkillRating(cls, pupilId, skillId, value))) onNotice(t('ratingsSaved'));
  }
  function exportCsv(named: boolean) {
    const csv = named ? buildNamedCsv(session) : buildAggregateCsv(session);
    downloadText(`${safeTitleForFile(session.classTitle)}-${named ? 'named' : 'aggregate'}.csv`, csv, 'text/csv;charset=utf-8');
    onNotice(t(named ? 'namedExported' : 'aggregateExported'));
  }

  if (screenMode === 'stage') return <ProjectorView singleScreen livePayload={stagePayload} onExitStage={() => setScreenMode('neutral')} />;
  if (screenMode === 'neutral') return (
    <div className="neutral-cover" data-testid="neutral-cover"><BrandMark size={58} /><div className="neutral-icon"><IconLock size={28} /></div><h1>{t('neutralTitle')}</h1><p>{t('neutralBody')}</p><button type="button" className="btn btn-light btn-large" onClick={() => setScreenMode('teacher')}>{t('showTeacherControls')}</button></div>
  );

  const timerElapsed = timerElapsedMs({ ...session.timer, startedAtMono: session.timer.startedAtMono }, now);
  const remaining = Math.max(0, session.timer.durationSeconds * 1000 - timerElapsed);
  const timerPct = session.timer.durationSeconds > 0 ? Math.min(100, ((session.timer.durationSeconds * 1000 - remaining) / (session.timer.durationSeconds * 1000)) * 100) : 0;
  const skillPupilId = session.pending?.pupilId ?? session.lastInvitedId;
  const skillPupil = skillPupilId ? session.rosterSnapshot.find((e) => e.id === skillPupilId) : null;

  return (
    <div className="page session-page">
      {conflict ? <div className="banner banner-danger" role="alert"><div><strong>{t('conflictTitle')}</strong><p>{t('conflictBody')}</p></div><button type="button" className="btn btn-small btn-primary" onClick={onReload}>{t('conflictReload')}</button></div> : null}
      <div className="session-header">
        <div><p className="eyebrow">{t('sessionTitle')} · {t('cycleNumber', { cycle: session.cycle })}</p><h1>{session.classTitle}</h1><p className="lede">{t('eligibleSummary', { eligible: eligibleList.length, total })}</p></div>
        <div className="session-header-actions">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => void openProjector()} disabled={conflict}><IconMonitor size={18} /> {t('openProjector')}</button>
          <button type="button" className="btn btn-dark btn-small" onClick={() => void enterSingleStage()} disabled={conflict}><IconEye size={18} /> {t('useThisScreen')}</button>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => { setKeepHistory(false); setEndOpen(true); }} disabled={conflict}>{t('endSession')}</button>
        </div>
      </div>
      {stageNotice ? <p className="notice notice-warning" role="status">{stageNotice}</p> : null}

      <div className="session-grid">
        <div className="session-main">
          <section className="stage-card" aria-label={t('stagePreview')}>
            <div className="stage-card-head"><div><h2>{t('stagePreview')}</h2><p>{t('stagePreviewHelp')}</p></div><button type="button" className="btn btn-secondary btn-small" onClick={() => document.getElementById('mode-panel')?.scrollIntoView({ behavior: 'smooth' })}><IconChart size={16} /> {t(modeKey(session.mode))}</button></div>
            <div className="stage-preview" ref={stageRef} tabIndex={0} onKeyDown={onStageKeyDown} aria-label={t('stagePreview')} data-testid="stage-preview">
              <div className="stage-preview-glow" aria-hidden="true" />
              {session.pending ? (<><p className="stage-kicker">{t('projectorNext')}</p><p className="stage-preview-name" data-testid="pending-name">{pendingName}</p><span className="stage-waiting-tag">{t('pendingTitle')}</span></>) : lastEntry ? (<><p className="stage-kicker">{t('projectorNext')}</p><p className="stage-preview-name">{displayNameFor(session, lastEntry)}</p></>) : (<><BrandMark size={46} /><p className="stage-preview-ready">{t('readyHeadline')}</p><p className="stage-preview-sub">{t('readySubline')}</p></>)}
              {session.settings.question ? <p className="stage-preview-question">{session.settings.question}</p> : null}
            </div>
            {session.pending ? (
              <div className="pending-panel" data-testid="pending-panel" aria-live="polite">
                <div className="pending-copy"><h3>{t('pendingTitle')}</h3><p>{t('pendingBody', { name: pendingName })}</p></div>
                <p className="outcome-prompt">{t('outcomePrompt')}</p>
                <div className="outcome-row">
                  <button type="button" className="btn btn-primary outcome-btn" disabled={busy || conflict} onClick={() => void runResult(commitOutcome(session, 'invited'))}><span>{t('outcomeInvited')}</span><small>{t('outcomeInvitedHelp')}</small></button>
                  <button type="button" className="btn btn-teal outcome-btn" disabled={busy || conflict} onClick={() => void runResult(commitOutcome(session, 'answered'))}><span>{t('outcomeAnswered')}</span><small>{t('outcomeAnsweredHelp')}</small></button>
                  <button type="button" className="btn btn-secondary outcome-btn" disabled={busy || conflict} onClick={() => void runResult(commitOutcome(session, 'pass'))}><span>{t('outcomePass')}</span><small>{t('outcomePassHelp')}</small></button>
                </div>
                <div className="pending-cancel-row">
                  <button type="button" className="btn btn-ghost btn-small" disabled={busy || conflict} onClick={() => void runResult(cancelDraw(session))}>{t('cancelDraw')}</button>
                  <button type="button" className="btn btn-ghost btn-small" disabled={busy || conflict} onClick={() => { const c = cancelDraw(session); if (c.ok) void runResult(reshuffle(c.session)); }}>{t('cancelAndReshuffle')}</button>
                  <span className="field-hint">{t('cancelDrawHelp')}</span>
                </div>
              </div>
            ) : (
              <div className="draw-area">
                {actionError ? <p className="form-error" role="alert">{actionError}</p> : null}
                {eligibleList.length === 0 ? <div className="notice notice-warning" role="alert"><strong>{t('noEligibleTitle')}</strong><p>{t('noEligibleBody')}</p></div> : null}
                {cycleComplete ? <div className="notice notice-teal" role="status"><strong>{t('cycleCompleteTitle')}</strong><p>{t('cycleCompleteBody')}</p><button type="button" className="btn btn-primary" disabled={busy || conflict} onClick={() => void runResult(startNewCycle(session))}>{t('startNewCycle')}</button></div> : null}
                {session.mode === 'teacher' ? (
                  <div className="teacher-choice"><h3>{t('teacherChoosePrompt')}</h3><p>{t('teacherChooseHelp')}</p><div className="teacher-choice-grid">{eligibleList.map((entry) => <button type="button" key={entry.id} className="choice-chip" disabled={busy || conflict} onClick={() => void draw(entry.id)} aria-label={t('teacherChoose', { name: displayNameFor(session, entry) })}><span className="choice-alias">{entry.alias}</span><span className="choice-name">{entry.displayName}</span></button>)}</div></div>
                ) : (
                  <div className="draw-cta-row"><button type="button" className="btn btn-primary btn-draw" disabled={busy || conflict || eligibleList.length === 0 || cycleComplete} onClick={() => void draw()} data-testid="draw-button"><IconSpark size={24} /><span>{session.events.length > 0 ? t('drawAgain') : t('drawNext')}</span></button><div className="draw-meta"><span>{t('eligibleSummary', { eligible: eligibleList.length, total })}</span>{session.mode === 'shuffle' ? <span>{t('bagRemaining', { count: session.bag.length })} · {t('cycleServed', { count: session.cycleServed.length })}</span> : null}<span>{t('localAutosave')}</span></div></div>
                )}
                <div className="undo-row"><button type="button" className="btn btn-ghost btn-small" disabled={busy || conflict || session.undoStack.length === 0} onClick={() => void runResult(undo(session))}>{t('undo')}</button><button type="button" className="btn btn-ghost btn-small" disabled={busy || conflict} onClick={() => { const r = reshuffle(session); if (r.ok) { void runResult(r).then((ok) => ok && onNotice(t('reshuffleDone'))); } else setActionError(t(errorKey(r.reason))); }}>{t('reshuffle')}</button><span className="field-hint">{t('undoHelp')}</span></div>
              </div>
            )}
          </section>

          <section className="panel coverage-panel">
            <div className="panel-head"><div><h2>{t('coverageTitle')}</h2><p>{t('coverageHelp')}</p></div><label className="inline-field"><span className="visually-hidden">{t('coverageGoalLabel')}</span><select value={session.settings.participationGoal} disabled={Boolean(session.pending) || conflict} onChange={(e) => void runResult(updateSettings(session, { participationGoal: Number(e.target.value) }))} aria-label={t('coverageGoalLabel')}>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 0 ? t('goalOff') : n === 1 ? t('goal1') : t(`goal${n}` as 'goal2')}</option>)}</select></label></div>
            <div className="coverage-stats"><div><strong>{nf.format(cov.current)}</strong><span>/ {nf.format(cov.eligibleCount)}</span><small>{t('coverageTitle')}</small></div><div><strong>{nf.format(cov.distinctInvited)}</strong><span>/ {nf.format(cov.eligibleCount)}</span><small>{t('distinctInvited')}</small></div><div><strong>{nf.format(session.events.length)}</strong><span>{t('totalEvents', { count: session.events.length }).replace(/^\d+\s*/, '')}</span><small>{t('totalInvitations')}</small></div></div>
            <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={Math.max(1, cov.eligibleCount)} aria-valuenow={cov.current} aria-label={t('coverageTitle')}><span style={{ width: `${Math.min(100, cov.eligibleCount ? (cov.current / cov.eligibleCount) * 100 : 0)}%` }} /></div>
            <p className="coverage-line">{cov.target > 1 ? t('coverageProgress', { current: cov.current, eligible: cov.eligibleCount, target: cov.target }) : t('coverageNoGoal', { current: cov.current, eligible: cov.eligibleCount })}</p>
            <div className="export-row"><button type="button" className="btn btn-secondary btn-small" onClick={() => exportCsv(false)}><IconDownload size={16} /> {t('exportSessionAggregate')}</button><button type="button" className="btn btn-ghost btn-small" onClick={() => setNamedOpen(true)}>{t('exportSessionNamed')}</button></div>
          </section>

          <section className="panel attendance-panel">
            <div className="panel-head"><div><h2>{t('attendanceTitle')}</h2><p>{t('attendanceHelp')}</p></div><label className="inline-field search-field"><span className="visually-hidden">{t('searchPupils')}</span><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('searchPupils')} aria-label={t('searchPupils')} /></label></div>
            <div className="attendance-list">{rosterInOrder(session.rosterSnapshot).filter((entry) => { const q = search.trim().toLowerCase(); return !q || entry.displayName.toLowerCase().includes(q) || entry.alias.toLowerCase().includes(q); }).map((entry) => {
              const absent = session.attendance[entry.id] === 'absent'; const paused = session.pausedIds.includes(entry.id); const ok = isEligibleEntry(entry, session);
              return <div className={`attendance-row${ok ? '' : ' is-excluded'}`} key={entry.id}><div className="attendance-person"><span className="seat-chip">{entry.alias}</span><span>{entry.displayName}</span>{paused ? <span className="tag">{t('pausedTag')}</span> : null}{absent ? <span className="tag tag-danger">{t('absentTag')}</span> : null}{!entry.enabled ? <span className="tag">{t('excludedTag')}</span> : null}</div><div className="attendance-actions"><button type="button" className={`seg-btn${!absent ? ' is-active' : ''}`} aria-pressed={!absent} aria-label={t('markPresentFor', { name: entry.displayName })} disabled={busy || conflict} onClick={() => void runResult(updateEligibility(session, { pupilId: entry.id, attendance: 'present' }))}>{t('attendancePresent')}</button><button type="button" className={`seg-btn danger${absent ? ' is-active' : ''}`} aria-pressed={absent} aria-label={t('markAbsentFor', { name: entry.displayName })} disabled={busy || conflict} onClick={() => void runResult(updateEligibility(session, { pupilId: entry.id, attendance: 'absent' }))}>{t('attendanceAbsent')}</button><button type="button" className={`seg-btn${paused ? ' is-paused' : ''}`} aria-pressed={paused} aria-label={paused ? t('unpauseFor', { name: entry.displayName }) : t('pauseFor', { name: entry.displayName })} disabled={busy || conflict} onClick={() => void runResult(updateEligibility(session, { pupilId: entry.id, paused: !paused }))}>{paused ? t('unpausePupil') : t('pausePupil')}</button></div></div>;
            })}</div>
          </section>
        </div>

        <aside className="session-side">
          <section className="panel mode-panel" id="mode-panel">
            <h2>{t('modeTitle')}</h2>
            <div className="mode-list" role="group" aria-label={t('modeTitle')}>{MODES.map((mode) => <button type="button" key={mode} className={`mode-option${session.mode === mode ? ' is-active' : ''}`} aria-pressed={session.mode === mode} disabled={busy || conflict || Boolean(session.pending)} onClick={() => { if (mode !== session.mode) setModeConfirm(mode); }}><span className="mode-radio" aria-hidden="true" /><span><strong>{t(modeKey(mode))}</strong><small>{t(`${modeKey(mode)}Short` as 'modeBalancedShort')}</small></span></button>)}</div>
            <p className="mode-explain" data-testid="mode-explain">{t(modeExplainKey(session.mode))}</p>
            {session.pending ? <p className="field-hint">{t('questionApplyHelp')}</p> : null}
            <div className="seed-box"><label className="field"><span>{t('seedTitle')}</span><input inputMode="numeric" value={seedInput} onChange={(e) => setSeedInput(e.target.value)} aria-invalid={seedError} disabled={Boolean(session.pending) || conflict} /></label><button type="button" className="btn btn-secondary btn-small" disabled={Boolean(session.pending) || conflict} onClick={() => { const n = Number(seedInput); if (!/^\d+$/.test(seedInput.trim()) || !Number.isInteger(n) || n < 0 || n > 4294967295) { setSeedError(true); setActionError(t('invalidSeed')); return; } setSeedError(false); const r = reshuffle(session, n); if (r.ok) void runResult(r).then((ok) => ok && onNotice(t('reshuffleDone'))); }}>{t('seedApply')}</button></div>
            <p className="fine-print">{t('seedHelp')}</p>
          </section>

          <section className="panel question-panel">
            <h2>{t('questionTitle')}</h2>
            <label className="field"><span>{t('questionLabel')}</span><textarea rows={3} value={question} maxLength={MAX_QUESTION} disabled={Boolean(session.pending) || conflict} onChange={(e) => setQuestion(e.target.value)} placeholder={t('questionPlaceholder')} /></label>
            <div className="example-chips">{['example1', 'example2', 'example3'].map((k) => <button type="button" key={k} disabled={Boolean(session.pending) || conflict} onClick={() => setQuestion(t(k as 'example1'))}>{t(k as 'example1')}</button>)}</div>
            <div className="form-actions"><button type="button" className="btn btn-secondary btn-small" disabled={Boolean(session.pending) || conflict || question === session.settings.question} onClick={() => { const r = updateSettings(session, { question }); if (r.ok) void runResult(r); }}>{t('questionApply')}</button><button type="button" className="btn btn-ghost btn-small" disabled={Boolean(session.pending) || conflict || !session.settings.question} onClick={() => { setQuestion(''); const r = updateSettings(session, { question: '' }); if (r.ok) void runResult(r); }}>{t('questionClear')}</button></div>
            <p className="fine-print">{t('questionHelp')}</p>
          </section>

          <section className="panel stage-settings-panel">
            <h2>{t('projectorTitle')}</h2>
            <fieldset className="plain-fieldset" disabled={Boolean(session.pending) || conflict}><legend>{t('aliasModeTitle')}</legend><div className="segmented">{(['alias', 'name', 'initials'] as const).map((m) => <button type="button" key={m} className={session.settings.aliasMode === m ? 'is-active' : ''} aria-pressed={session.settings.aliasMode === m} onClick={() => { const r = updateSettings(session, { aliasMode: m }); if (r.ok) void runResult(r); }}>{t(m === 'alias' ? 'aliasModeAlias' : m === 'name' ? 'aliasModeName' : 'aliasModeInitials')}</button>)}</div></fieldset>
            {collisions.length > 0 ? <p className="form-error" role="alert">{t('aliasCollision', { labels: collisions.map((c) => `${c.label} ×${c.count}`).join(', ') })}</p> : null}
            <div className="alias-preview"><span>{t('aliasPreview')}</span><strong>{pendingEntry ? t('aliasPreviewFirst', { name: pendingName }) : lastEntry ? t('aliasPreviewLast', { name: displayNameFor(session, lastEntry) }) : t('aliasPreviewNone')}</strong><small>{eligibleList.slice(0, 5).map((e) => displayNameFor(session, e)).join(' · ')}{eligibleList.length > 5 ? ' …' : ''}</small></div>
            <button type="button" className="btn btn-secondary btn-block" disabled={conflict || collisions.length > 0} onClick={() => void openProjector()}><IconMonitor size={18} /> {t('openProjector')}</button><p className="fine-print">{t('openProjectorHelp')}</p>
            <button type="button" className="btn btn-ghost btn-block" disabled={conflict || collisions.length > 0} onClick={() => void enterSingleStage()}><IconEye size={16} /> {t('useThisScreen')}</button><p className="fine-print">{t('useThisScreenHelp')}</p>
            <hr />
            <h3><IconClock size={18} /> {t('timerTitle')}</h3>
            <label className="check-row"><input type="checkbox" checked={session.settings.timerSeconds > 0} disabled={Boolean(session.pending) || session.timer.running || conflict} onChange={(e) => { if (!e.target.checked) { const r = updateSettings(session, { timerSeconds: 0 }); if (r.ok) void runResult(r); } else { const n = Number(timerInput); if (!Number.isInteger(n) || n < 5 || n > 180) { setTimerError(true); return; } setTimerError(false); const r = updateSettings(session, { timerSeconds: n }); if (r.ok) void runResult(r); } }} /><span>{session.settings.timerSeconds > 0 ? t('timerRunning').replace(t('timerRunning'), t('timerTitle')) : t('timerOff')}</span></label>
            {session.settings.timerSeconds === 0 ? <div className="timer-set-row"><label className="field"><span>{t('timerSecondsLabel')}</span><input type="number" min={5} max={180} step={5} value={timerInput} onChange={(e) => setTimerInput(e.target.value)} /></label><button type="button" className="btn btn-secondary btn-small" disabled={Boolean(session.pending) || session.timer.running || conflict} onClick={() => { const n = Number(timerInput); if (!Number.isInteger(n) || n < 5 || n > 180) { setTimerError(true); return; } setTimerError(false); const r = updateSettings(session, { timerSeconds: n }); if (r.ok) void runResult(r); }}>{t('timerSet')}</button></div> : <div className="timer-live"><div><strong>{session.timer.durationSeconds > 0 ? Math.ceil(remaining / 1000) : 0}s</strong><span>{remaining <= 0 ? t('timerDone') : session.timer.running ? t('timerRunning') : t('timerPaused', { seconds: Math.ceil(remaining / 1000) })}</span></div><div className="progress-track slim"><span style={{ width: `${timerPct}%` }} /></div><div className="timer-actions"><button type="button" className="btn btn-secondary btn-small" disabled={busy || conflict} onClick={() => { const r = session.timer.running ? pauseTimer(session, nowMono()) : startTimer(session, nowMono()); if (r.ok) void runResult(r); }}>{session.timer.running ? t('timerPause') : remaining <= 0 ? t('timerStart') : t('timerResume')}</button><button type="button" className="btn btn-ghost btn-small" disabled={session.timer.running || conflict} onClick={() => { const r = resetTimer(session); if (r.ok) void runResult(r); }}>{t('timerReset')}</button></div></div>}
            {timerError ? <p className="form-error" role="alert">{t('timerInvalid')}</p> : null}<p className="fine-print">{t('timerHelp')}</p>
          </section>

          {complexMode ? (
            <section className="panel skills-focus-panel">
              <div className="panel-head"><h2><IconChart size={18} /> {t('skillsFocusTitle')}</h2><button type="button" className="btn btn-ghost btn-small" onClick={onComplex}>{t('off')}</button></div>
              <p className="fine-print">{t('skillsFocusHelp')}</p>
              {!cls ? <p className="empty-note">{t('manageInClass')}</p> : cls.skills.length === 0 ? <p className="empty-note">{t('skillsNoSkills')} <button type="button" className="link-button" onClick={() => navigate(`class/${cls.id}`)}>{t('manageSkillsInClass')}</button></p> : !skillPupil ? <p className="empty-note">{t('selectPupilForSkills')}</p> : (
                <div className="skill-quick-list">{cls.skills.map((skill) => <div className="skill-quick-row" key={skill.id}><span>{skill.name}</span><div className="rating-chips" role="group" aria-label={t('ratingShort', { pupil: skillPupil.displayName, skill: skill.name })}>{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} className={cls.skillRatings[skillPupil.id]?.[skill.id] === n ? 'is-active' : ''} aria-pressed={cls.skillRatings[skillPupil.id]?.[skill.id] === n} onClick={() => void onSkillRating(skillPupil.id, skill.id, cls.skillRatings[skillPupil.id]?.[skill.id] === n ? 0 : n)}>{n}</button>)}</div></div>)}</div>
              )}
            </section>
          ) : <section className="panel skills-cta"><span className="promise-icon"><IconChart /></span><div><h2>{t('complexMode')}</h2><p>{t('complexModeHelp')}</p><button type="button" className="btn btn-secondary btn-small" onClick={onComplex}>{t('complexModeToggle')}</button></div></section>}

          <section className="panel private-record-panel">
            <h2>{t('sessionPrivateTitle')}</h2><p className="fine-print">{t('sessionPrivateHelp')}</p>
            {session.events.length === 0 ? <p className="empty-note">{t('historyEmpty')}</p> : (
              <><div className="event-feed">{session.events.slice().reverse().slice(0, 12).map((event) => { const entry = session.rosterSnapshot.find((e) => e.id === event.pupilId); const label = entry ? displayNameFor(session, entry) : '—'; return <div className="event-row" key={event.id}><span className="event-seq">{event.sequence}</span><span className={`event-kind kind-${event.kind}`}>{t(outcomeKey(event.kind))}</span><span className="event-name">{label}</span><span className="event-mode">{event.mode === 'teacher' ? t('eventManual') : t('eventAuto')}</span></div>; })}</div>
              <details className="counts-details"><summary>{t('pupilCounts')}</summary><div className="counts-grid">{rosterInOrder(session.rosterSnapshot).map((entry) => <div key={entry.id}><span>{entry.alias}</span><strong>{t('countValue', { count: session.counts[entry.id] ?? 0 })}</strong></div>)}</div></details></>
            )}
            <div className="session-downloads"><span className="field-hint">{t('downloadPending')}</span>{DOWNLOADS.slice(0, 5).map((d) => <a key={d.file} href={`${RELEASE}/${d.file}`} target="_blank" rel="noreferrer" className="download-row compact"><span>{t(d.key)}</span><span className="pending-tag">{t('downloadUnavailable')}</span></a>)}</div>
          </section>
        </aside>
      </div>

      {modeConfirm ? <Modal title={t('switchModeTitle', { mode: t(modeKey(modeConfirm)) })} onClose={() => setModeConfirm(null)} closeLabel={t('close')} size="sm"><p>{t('switchModeBody')}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setModeConfirm(null)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-primary" onClick={() => { const target = modeConfirm; setModeConfirm(null); if (target) void runResult(setMode(session, target)); }}>{t('switchModeConfirm')}</button></div></Modal> : null}
      {namedOpen ? <Modal title={t('namedExportTitle')} onClose={() => setNamedOpen(false)} closeLabel={t('close')} size="sm"><p>{t('namedExportBody')}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setNamedOpen(false)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-primary" onClick={() => { exportCsv(true); setNamedOpen(false); }}>{t('namedExportConfirm')}</button></div></Modal> : null}
      {endOpen ? <Modal title={t('endSessionTitle')} onClose={() => setEndOpen(false)} closeLabel={t('close')} size="sm">{session.pending ? <p className="form-error" role="alert">{t('endSessionNeedsResolved')}</p> : <><p>{t('endSessionBody')}</p><label className="check-row"><input type="checkbox" checked={keepHistory} onChange={(e) => setKeepHistory(e.target.checked)} /><span>{t('keepHistory')}</span></label><p className="fine-print">{t('keepHistoryHelp')} {t('historyLimitNote', { limit: historyLimit })}</p></>}<div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setEndOpen(false)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-primary" disabled={Boolean(session.pending)} onClick={() => { setEndOpen(false); void onEnd(keepHistory); }}>{t('endSessionConfirm')}</button></div></Modal> : null}
    </div>
  );
}
function isEligibleEntry(entry: { enabled: boolean; id: string }, session: Session) { return entry.enabled && session.attendance[entry.id] !== 'absent' && !session.pausedIds.includes(entry.id); }

/* ------------------------------- History ------------------------------- */
function HistoryView({ t, locale, history, limit, onDelete, onClear }: { t: Translate; locale: Locale; history: HistoryRecord[]; limit: number; onDelete: (id: string) => Promise<void>; onClear: () => Promise<void> }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const df = dateFormatter(locale); const nf = numberFormatter(locale);
  return (
    <div className="page">
      <div className="page-heading"><div><p className="eyebrow">{t('privacyShort')}</p><h1>{t('historyTitle')}</h1><p className="lede">{t('historyIntro')}</p></div>{history.length > 0 ? <button type="button" className="btn btn-danger-outline btn-small" onClick={() => setClearOpen(true)}><IconTrash size={16} /> {t('historyClear')}</button> : null}</div>
      {history.length === 0 ? <section className="empty-hero compact"><div className="empty-hero-mark"><IconHistory size={44} /></div><h2>{t('historyEmptyTitle')}</h2><p>{t('historyEmptyBody')}</p></section> : (
        <><p className="notice">{t('historyKeptLimit', { limit })}</p><div className="history-list">{history.slice(0, limit).map((record) => {
          const open = openId === record.id; const modeSummary = (Object.entries(record.byMode) as Array<[SelectionMode, number]>).filter(([, n]) => n > 0).map(([m, n]) => `${t(modeKey(m))} ${n}`).join(' · ');
          return <article className="history-card panel" key={record.id}><div className="history-head"><div><h2>{record.classTitle}</h2><p className="muted">{df.format(new Date(record.endedAt))}</p></div><button type="button" className="btn btn-ghost btn-small" onClick={() => setOpenId(open ? null : record.id)}>{open ? t('historyHide') : t('historyOpen')}</button></div><div className="history-stats"><span><strong>{nf.format(record.totalInvitations)}</strong>{t('totalInvitations')}</span><span><strong>{nf.format(record.distinctInvited)}</strong>{t('distinctInvited')}</span><span><strong>{nf.format(record.rosterCount)}</strong>{t('pupilColumn')}</span></div><p className="fine-print">{t('historySummary', { invitations: record.totalInvitations, distinct: record.distinctInvited, date: df.format(new Date(record.endedAt)) })}</p>{modeSummary ? <p className="fine-print">{t('historyModeLine', { summary: modeSummary })}</p> : null}{open ? <div className="history-detail"><p className="field-hint">{t('historyRosterCount', { count: record.rosterCount, eligible: record.eligibleCountAtEnd })}</p><div className="roster-table-wrap"><table className="data-table"><thead><tr><th>#</th><th>{t('displayNameLabel')}</th><th>{t('seatLabel')}</th><th>{t('pupilCounts')}</th></tr></thead><tbody>{record.roster.map((entry, i) => <tr key={entry.id}><td>{i + 1}</td><td>{entry.displayName}</td><td><span className="seat-chip">{entry.alias}</span></td><td>{t('countValue', { count: entry.count })}</td></tr>)}</tbody></table></div><button type="button" className="btn btn-danger-outline btn-small" onClick={() => setDeleteId(record.id)}><IconTrash size={16} /> {t('historyDelete')}</button></div> : null}</article>;
        })}</div></>
      )}
      {deleteId ? <Modal title={t('historyDeleteTitle')} onClose={() => setDeleteId(null)} closeLabel={t('close')} size="sm"><p>{t('historyDeleteBody', { title: history.find((h) => h.id === deleteId)?.classTitle ?? '' })}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setDeleteId(null)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-danger" onClick={() => { const id = deleteId; setDeleteId(null); if (id) void onDelete(id); }}>{t('historyDelete')}</button></div></Modal> : null}
      {clearOpen ? <Modal title={t('historyClearTitle')} onClose={() => setClearOpen(false)} closeLabel={t('close')} size="sm"><p>{t('historyClearBody')}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setClearOpen(false)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-danger" onClick={() => { setClearOpen(false); void onClear(); }}>{t('historyClear')}</button></div></Modal> : null}
    </div>
  );
}

/* ------------------------------- Settings ------------------------------ */
function SettingsView({ t, settings, classes, session, history, locale, onChange, onReset, onImported }: { t: Translate; settings: AppSettings; classes: ClassRoom[]; session: Session | null; history: HistoryRecord[]; locale: Locale; onChange: (patch: Partial<AppSettings>) => Promise<void>; onReset: () => Promise<void>; onImported: (backup: BackupFile, mode: 'replace' | 'merge') => Promise<void> }) {
  const [resetOpen, setResetOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [backupName, setBackupName] = useState('');
  const [backup, setBackup] = useState<BackupFile | null>(null);
  const [backupErrors, setBackupErrors] = useState<string[]>([]);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const version = '1.0.0';
  async function readBackup(file: File) {
    setBackup(null); setBackupErrors([]);
    if (file.size > 10 * 1024 * 1024) { setBackupErrors([t('backupReadError')]); return; }
    try {
      const value: unknown = JSON.parse(await file.text());
      const result = validateBackup(value, file.size);
      if (!result.ok || !result.backup) { setBackupErrors(result.errors.slice(0, 6)); return; }
      setBackupName(file.name); setBackup(result.backup);
    } catch { setBackupErrors([t('backupReadError')]); }
  }
  function exportAll() { const data = createBackup(classes, session, history, settings); downloadText(`Spotlight-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json'); }
  return (
    <div className="page settings-page">
      <div className="page-heading"><div><p className="eyebrow">{t('privacyShort')}</p><h1>{t('settingsTitle')}</h1><p className="lede">{t('settingsIntro')}</p></div></div>
      <div className="settings-grid">
        <section className="panel"><h2>{t('settingsAppearance')}</h2><label className="field"><span>{t('language')}</span><select value={settings.locale} onChange={(e) => void onChange({ locale: e.target.value as Locale })}><option value="en-GB">{t('languageEnglish')}</option><option value="zh-Hans">{t('languageChinese')}</option></select></label><label className="field"><span>{t('theme')}</span><select value={settings.theme} onChange={(e) => void onChange({ theme: e.target.value as AppSettings['theme'] })}><option value="system">{t('themeSystem')}</option><option value="light">{t('themeLight')}</option><option value="dark">{t('themeDark')}</option></select></label></section>
        <section className="panel"><h2>{t('settingsTeaching')}</h2><label className="check-row"><input type="checkbox" checked={settings.complexMode} onChange={(e) => void onChange({ complexMode: e.target.checked })} /><span><strong>{t('settingsComplex')}</strong><small>{t('settingsComplexHelp')}</small></span></label><label className="check-row"><input type="checkbox" checked={settings.historyOptIn} onChange={(e) => void onChange({ historyOptIn: e.target.checked })} /><span><strong>{t('settingsHistoryDefault')}</strong><small>{t('settingsHistoryDefaultHelp')}</small></span></label><label className="field"><span>{t('settingsHistoryLimit')}</span><select value={settings.historyLimit} onChange={(e) => void onChange({ historyLimit: Number(e.target.value) })}>{HISTORY_LIMITS.map((n) => <option key={n} value={n}>{t('historyLimitOption', { count: n })}</option>)}</select></label><p className="fine-print">{t('settingsHistoryLimitHelp')}</p></section>
        <section className="panel"><h2>{t('settingsData')}</h2><button type="button" className="btn btn-secondary btn-block" onClick={exportAll}><IconDownload size={18} /> {t('exportBackup')}</button><p className="fine-print">{t('exportBackupHelp')}</p><button type="button" className="btn btn-secondary btn-block" onClick={() => { setBackup(null); setBackupErrors([]); setImportOpen(true); }}><IconShield size={18} /> {t('importBackup')}</button><p className="fine-print">{t('importBackupHelp')}</p><hr /><p className="fine-print">{t('storageNote')}</p><button type="button" className="btn btn-danger-outline btn-block" onClick={() => setResetOpen(true)}><IconTrash size={18} /> {t('resetAll')}</button><p className="fine-print">{t('resetAllHelp')}</p></section>
        <section className="panel about-panel"><BrandMark size={52} /><h2>{t('appName')}</h2><p className="tagline">{t('tagline')}</p><p>{t('appDescription')}</p><p className="fine-print">{t('versionLine', { version })}</p><p className="fine-print">{t('noAnalytics')}</p><div className="about-links"><a href="https://github.com/purysho/Spotlight/blob/main/docs/privacy.md" target="_blank" rel="noreferrer">{t('docPrivacy')}</a><a href="https://github.com/purysho/Spotlight/blob/main/docs/accessibility.md" target="_blank" rel="noreferrer">{t('docAccessibility')}</a><a href="https://github.com/purysho/Spotlight/blob/main/docs/release.md" target="_blank" rel="noreferrer">{t('docRelease')}</a></div><p className="fine-print">{t('firstLaunchNote')}</p></section>
      </div>
      {resetOpen ? <Modal title={t('resetAllTitle')} onClose={() => setResetOpen(false)} closeLabel={t('close')} size="sm"><p>{t('resetAllBody')}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setResetOpen(false)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-danger" onClick={() => { setResetOpen(false); void onReset(); }}>{t('resetAllConfirm')}</button></div></Modal> : null}
      {importOpen ? <Modal title={t('backupTitle')} onClose={() => setImportOpen(false)} closeLabel={t('close')} size="md" footer={<><button type="button" className="btn btn-ghost" onClick={() => setImportOpen(false)}>{t('cancel')}</button>{backup ? <><button type="button" className="btn btn-secondary" onClick={() => { void onImported(backup, 'merge').then(() => setImportOpen(false)); }}>{t('backupMerge')}</button><button type="button" className="btn btn-danger" onClick={() => setReplaceOpen(true)}>{t('backupReplace')}</button></> : null}</>}>
        <input ref={fileRef} id="backup-file" type="file" accept=".json,application/json" className="visually-hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void readBackup(file); }} />
        <label htmlFor="backup-file" className="btn btn-secondary"><IconShield size={18} /> {t('chooseBackupFile')}</label>
        {backupErrors.length > 0 ? <div className="form-error" role="alert">{backupErrors.map((err) => <p key={err}>{t('backupImportError', { message: err })}</p>)}</div> : null}
        {backup ? <div className="backup-preview"><h3>{t('backupPreview')}</h3><p>{t('backupSummary', { name: backupName, classes: backup.classes.length, history: backup.history.length, session: backup.activeSession ? t('backupSessionYes') : t('backupSessionNo'), schema: backup.schemaVersion })}</p><ul className="backup-class-list">{backup.classes.map((c) => <li key={c.id}>{c.title} · {t('classPupilCount', { count: c.pupils.length })}</li>)}</ul><div className="backup-options"><div><strong>{t('backupMerge')}</strong><p>{t('backupMergeHelp')}</p></div><div><strong>{t('backupReplace')}</strong><p>{t('backupReplaceHelp')}</p></div></div></div> : <p className="empty-note">{t('importBackupHelp')}</p>}
      </Modal> : null}
      {replaceOpen && backup ? <Modal title={t('backupReplaceTitle')} onClose={() => setReplaceOpen(false)} closeLabel={t('close')} size="sm"><p>{t('backupReplaceBody', { name: backupName })}</p><div className="modal-actions"><button type="button" className="btn btn-ghost" onClick={() => setReplaceOpen(false)} autoFocus>{t('cancel')}</button><button type="button" className="btn btn-danger" onClick={() => { setReplaceOpen(false); setImportOpen(false); void onImported(backup, 'replace'); }}>{t('backupReplaceConfirm')}</button></div></Modal> : null}
    </div>
  );
}
