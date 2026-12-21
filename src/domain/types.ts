export type Locale = 'en-GB' | 'zh-Hans';
export type ThemePreference = 'system' | 'light' | 'dark';
export type SelectionMode = 'balanced' | 'shuffle' | 'random' | 'teacher';
export type Outcome = 'invited' | 'answered' | 'pass';
export type AttendanceStatus = 'present' | 'absent';
export type AliasMode = 'alias' | 'name' | 'initials';

export interface Skill {
  id: string;
  name: string;
  createdAt: string;
}

export interface Pupil {
  id: string;
  displayName: string;
  alias: string;
  enabled: boolean;
}

/** A class is the editable, long-lived roster. It is never mutated by a session. */
export interface ClassRoom {
  id: string;
  title: string;
  pupils: Pupil[];
  skills: Skill[];
  /** pupilId -> skillId -> rating 1..5. A missing entry means "not assessed". */
  skillRatings: Record<string, Record<string, number>>;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
}

/** A frozen copy of one roster entry inside a session. */
export interface RosterEntry {
  id: string;
  displayName: string;
  alias: string;
  enabled: boolean;
  order: number;
}

export interface SelectionSettings {
  aliasMode: AliasMode;
  /** 0 disables the optional timer. Otherwise 5..180 seconds. */
  timerSeconds: number;
  noImmediateRepeat: boolean;
  /** 0 disables the optional coverage goal. Otherwise 1..5 invitations. */
  participationGoal: number;
  question: string;
  complexMode: boolean;
}

export interface DrawState {
  counts: Record<string, number>;
  lastInvitedId: string | null;
  rngState: number;
  bag: string[];
  cycleServed: string[];
  cycle: number;
}

export interface PendingDraw {
  pupilId: string;
  mode: SelectionMode;
  preDraw: DrawState;
  postDraw: DrawState;
  createdAt: string;
}

export interface SessionEvent {
  id: string;
  pupilId: string;
  /** Every event is one committed invitation; "pass" never removes eligibility. */
  kind: Outcome;
  mode: SelectionMode;
  sequence: number;
  createdAt: string;
}

export interface SessionLogEntry {
  id: string;
  kind:
    | 'session-start'
    | 'mode-change'
    | 'eligibility-change'
    | 'question'
    | 'settings'
    | 'pending'
    | 'cancel'
    | 'commit'
    | 'undo'
    | 'cycle-new'
    | 'reshuffle'
    | 'end';
  detail: string;
  createdAt: string;
  revision: number;
}

export interface UndoSnapshot {
  attendance: Record<string, AttendanceStatus>;
  pausedIds: string[];
  counts: Record<string, number>;
  lastInvitedId: string | null;
  rngState: number;
  bag: string[];
  cycleServed: string[];
  cycle: number;
  eventCount: number;
  logCount: number;
}

export interface UndoEntry {
  state: UndoSnapshot;
  label: string;
  createdAt: string;
}

export interface TimerState {
  durationSeconds: number;
  elapsedMs: number;
  running: boolean;
  /** Absolute monotonic epoch (performance.timeOrigin + performance.now()). */
  startedAtMono: number | null;
}

export interface Session {
  id: string;
  classId: string;
  classTitle: string;
  rosterSnapshot: RosterEntry[];
  attendance: Record<string, AttendanceStatus>;
  pausedIds: string[];
  mode: SelectionMode;
  seed: number;
  rngState: number;
  bag: string[];
  cycleServed: string[];
  cycle: number;
  counts: Record<string, number>;
  lastInvitedId: string | null;
  pending: PendingDraw | null;
  events: SessionEvent[];
  undoStack: UndoEntry[];
  settings: SelectionSettings;
  timer: TimerState;
  status: 'active' | 'ended';
  revision: number;
  createdAt: string;
  updatedAt: string;
  log: SessionLogEntry[];
  schemaVersion: 1;
}

/** Sanitised payload sent to the projector window. Never add roster or history here. */
export interface PublicStagePayload {
  sessionId: string;
  revision: number;
  locale: Locale;
  hasSelection: boolean;
  /** "p:<n>" while a draw is pending; "c:<n>" once committed. Used only for polite announcements. */
  selectionKey: string;
  displayName: string;
  question: string;
  modeLabel: 'balanced' | 'shuffle' | 'random' | 'teacher';
  progress: {
    current: number;
    target: number;
    distinctInvited: number;
    eligibleCount: number;
  };
  timer: {
    durationSeconds: number;
    elapsedMs: number;
    running: boolean;
    startedAtMono: number | null;
  };
  neutralNext: boolean;
  reducedMotion: boolean;
}

export interface AppSettings {
  locale: Locale;
  theme: ThemePreference;
  historyOptIn: boolean;
  historyLimit: number;
  complexMode: boolean;
}

export interface HistoryRecord {
  id: string;
  classId: string;
  classTitle: string;
  startedAt: string;
  endedAt: string;
  rosterCount: number;
  eligibleCountAtEnd: number;
  totalInvitations: number;
  distinctInvited: number;
  byMode: Record<SelectionMode, number>;
  counts: Record<string, number>;
  roster: Array<{ id: string; displayName: string; alias: string; count: number; eligible: boolean }>;
  events: SessionEvent[];
  schemaVersion: 1;
}

export interface BackupFile {
  app: 'spotlight';
  schemaVersion: 1;
  exportedAt: string;
  classes: ClassRoom[];
  activeSession: Session | null;
  history: HistoryRecord[];
  settings: AppSettings;
}

export type ProposalFailure =
  | 'inactive'
  | 'pending'
  | 'no-eligible'
  | 'cycle-complete'
  | 'teacher-required'
  | 'not-eligible'
  | 'unknown-pupil';

export type ProposalResult =
  | { ok: true; session: Session; pending: PendingDraw }
  | { ok: false; reason: ProposalFailure };

export type CommitResult =
  | { ok: true; session: Session }
  | { ok: false; reason: 'no-pending' | 'invalid-pending' | 'inactive'; details?: string[] };

export type SimpleResult =
  | { ok: true; session: Session }
  | { ok: false; reason: string; details?: string[] };

export type ModeResult =
  | { ok: true; session: Session }
  | { ok: false; reason: string; details?: string[] };
