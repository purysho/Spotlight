import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { MAX_PUPILS, MAX_CLASS_TITLE } from '../domain/constants';
import { parseRosterText, seatLabel, type CsvParseResult } from '../domain/csv';
import { clampText } from '../domain/ids';
import type { Locale, Pupil } from '../domain/types';
import type { Translate } from '../i18n';
import { Modal } from './Modal';
import { IconFile, IconUpload } from './Icons';

interface ImportModalProps {
  mode: 'create' | 'add';
  locale: Locale;
  t: Translate;
  existingPupils?: Pupil[];
  existingTitle?: string;
  onClose: () => void;
  onConfirm: (payload: { title: string; names: string[]; aliases: Array<string | null> }) => Promise<void> | void;
}

interface PreviewState {
  parsed: CsvParseResult;
  names: string[];
  aliases: Array<string | null>;
  duplicates: string[];
  remainingSlots: number;
  truncated: boolean;
}

const MAX_ROSTER_FILE = 2 * 1024 * 1024;

export function ImportModal({ mode, locale, t, existingPupils = [], existingTitle = '', onClose, onConfirm }: ImportModalProps) {
  const [title, setTitle] = useState(existingTitle);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duplicateAck, setDuplicateAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const existingCount = existingPupils.length;
  const existingNames = useMemo(() => new Set(existingPupils.map((pupil) => pupil.displayName)), [existingPupils]);

  const resetPreview = () => {
    setPreview(null);
    setError(null);
    setDuplicateAck(false);
  };

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_ROSTER_FILE) {
      setError(t('fileTooLarge'));
      resetPreview();
      return;
    }
    try {
      const content = await file.text();
      setText(content);
      resetPreview();
    } catch {
      setError(t('fileReadError'));
    }
  }

  function buildPreview() {
    setError(null);
    const parsed = parseRosterText(text);
    if (parsed.names.length === 0) {
      setError(t('noNamesFound'));
      setPreview(null);
      return;
    }
    const remainingSlots = Math.max(0, MAX_PUPILS - existingCount);
    const names = parsed.names.slice(0, remainingSlots);
    const aliases = parsed.aliases.slice(0, remainingSlots);
    const truncated = parsed.truncated || parsed.names.length > remainingSlots;
    const duplicateNames = new Set<string>(parsed.duplicates.map((entry) => entry.name));
    for (const name of names) if (existingNames.has(name)) duplicateNames.add(name);
    setPreview({
      parsed,
      names,
      aliases,
      duplicates: Array.from(duplicateNames),
      remainingSlots,
      truncated,
    });
    setDuplicateAck(false);
  }

  async function confirm() {
    if (!preview || preview.names.length === 0) return;
    const needsAck = preview.duplicates.length > 0;
    if (needsAck && !duplicateAck) {
      setError(t('duplicateCheckRequired'));
      return;
    }
    const cleanTitle = clampText(title.trim(), MAX_CLASS_TITLE).value;
    if (mode === 'create' && !cleanTitle) {
      setError(t('titleRequired'));
      return;
    }
    setBusy(true);
    try {
      await onConfirm({ title: cleanTitle, names: preview.names, aliases: preview.aliases });
    } finally {
      setBusy(false);
    }
  }

  const needsAck = Boolean(preview && preview.duplicates.length > 0);
  const canConfirm = Boolean(preview && preview.names.length > 0 && (!needsAck || duplicateAck) && !busy);

  return (
    <Modal
      title={mode === 'create' ? t('createClassTitle') : t('importIntoClass', { title: existingTitle })}
      onClose={onClose}
      closeLabel={t('close')}
      size="lg"
      testId="import-modal"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {t('cancel')}
          </button>
          {preview ? (
            <button type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={!canConfirm} data-testid="confirm-import">
              {mode === 'create' ? t('confirmCreate') : t('confirmImport')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={buildPreview} data-testid="preview-import">
              {t('previewImport')}
            </button>
          )}
        </>
      }
    >
      <div className="import-form">
        {mode === 'create' ? (
          <label className="field">
            <span>{t('classTitleLabel')}</span>
            <input
              type="text"
              value={title}
              maxLength={MAX_CLASS_TITLE}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={locale === 'zh-Hans' ? '例如：高一（3）班' : 'For example: Year 9 · English'}
              autoComplete="off"
              data-testid="class-title-input"
            />
          </label>
        ) : null}
        <label className="field">
          <span>{t('pasteNamesLabel')}</span>
          <textarea
            value={text}
            rows={7}
            onChange={(event) => {
              setText(event.target.value);
              resetPreview();
            }}
            placeholder={t('pasteNamesPlaceholder')}
            spellCheck={false}
            data-testid="roster-text"
          />
        </label>
        <div className="import-file-row">
          <input ref={fileRef} id="roster-file" className="visually-hidden" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => void handleFile(event)} />
          <label htmlFor="roster-file" className="btn btn-secondary btn-small">
            <IconFile size={18} /> {t('chooseCsvFile')}
          </label>
          <span className="field-hint">{t('rosterHelp')}</span>
        </div>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {preview ? (
          <section className="import-preview" aria-live="polite" data-testid="import-preview">
            <h3>{t('previewTitle')}</h3>
            <p className="preview-count">{t('previewCount', { count: preview.names.length })}</p>
            {preview.parsed.skippedHeader ? <p className="hint-line">{t('previewHeaderSkipped')}</p> : null}
            {preview.parsed.aliases.some((alias) => Boolean(alias)) ? <p className="hint-line">{t('previewAliases')}</p> : null}
            {preview.truncated ? (
              <p className="notice notice-warning" role="status">
                {t('previewTruncated')}
              </p>
            ) : null}
            <ol className="preview-names" aria-label={t('previewTitle')}>
              {preview.names.slice(0, 8).map((name, index) => (
                <li key={`${name}-${index}`}>
                  <span>{name}</span>
                  <span className="muted">{preview.aliases[index] ?? seatLabel(locale === 'zh-Hans' ? '学生' : 'Student', existingCount + index, existingCount + preview.names.length)}</span>
                </li>
              ))}
              {preview.names.length > 8 ? <li className="muted">… +{preview.names.length - 8}</li> : null}
            </ol>
            {preview.names.length === 0 ? (
              <p className="form-error" role="alert">
                {t('rosterTooMany')}
              </p>
            ) : null}
            {needsAck ? (
              <>
                <p className="notice notice-warning" role="status">
                  {t('previewDuplicates', { names: preview.duplicates.join(', ') })}
                </p>
                <label className="check-row">
                  <input type="checkbox" checked={duplicateAck} onChange={(event) => setDuplicateAck(event.target.checked)} />
                  <span>{t('duplicateConfirm')}</span>
                </label>
              </>
            ) : null}
          </section>
        ) : (
          <div className="import-tip">
            <IconUpload size={18} aria-hidden />
            <span>{t('aliasAuto')}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
