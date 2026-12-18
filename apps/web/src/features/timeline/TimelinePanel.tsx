import { useCallback, useEffect, useRef, useState } from 'react';
import { InlineTextEditor } from '../../components/InlineTextEditor';
import { Icon } from '../../components/Icon';
import { FieldValueList } from '../../fieldRenderers';
import type { Translate } from '../../localization';
import type { TaskItemDetailResponse, TaskTimelineEntryResponse } from '../../types';
import { formatDateTime } from '../../appUtils';
import type { NoteActions } from './useTaskNotes';

interface TimelineProps extends NoteActions {
  task: TaskItemDetailResponse;
  readOnly: boolean;
  onDirtyChange: (isDirty: boolean) => void;
  onQueueDeleteTimelineEntry: (entryId: string) => void;
  onUndoDeleteTimelineEntry: (entryId: string) => void;
  pendingDeletedNoteIds: string[];
  t: Translate;
}

export function TimelinePanel(props: TimelineProps) {
  const { task, readOnly, t, onDirtyChange, onAddTimelineEntry } = props;
  const notes = task.timelineEntries.filter((entry) => entry.kind === 'NoteAdded');
  const dirtySources = useRef(new Set<string>());
  const updateDirtySource = useCallback((source: string, dirty: boolean) => {
    if (dirty) dirtySources.current.add(source);
    else dirtySources.current.delete(source);
    onDirtyChange(dirtySources.current.size > 0);
  }, [onDirtyChange]);

  return (
    <section className="timeline-panel notes-panel" aria-labelledby="timeline-title">
      <div className="section-heading">
        <h3 id="timeline-title">
          <Icon name="note" />{t('notes')} <span className="note-count-label">{notes.length}</span>
        </h3>
      </div>
      {!readOnly && (
        <NoteComposer onAdd={onAddTimelineEntry} onDirty={updateDirtySource} t={t} />
      )}
      <ol className="timeline-list">
        {notes.length === 0 && <li className="empty-copy">{t('noNotesYet')}</li>}
        {notes.map((entry) => (
          <NoteEntry key={entry.id} {...props} entry={entry} onDirtySourceChange={updateDirtySource} />
        ))}
      </ol>
    </section>
  );
}

type ReportDirty = (source: string, dirty: boolean) => void;

export function NoteComposer({ onAdd, onDirty, t }: {
  onAdd: NoteActions['onAddTimelineEntry'];
  onDirty: ReportDirty;
  t: Translate;
}) {
  const [note, setNote] = useState('');
  const [checklist, setChecklist] = useState(false);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const dirty = Boolean(note.trim());

  useEffect(() => {
    onDirty('composer', dirty);
    return () => onDirty('composer', false);
  }, [dirty, onDirty]);

  return (
    <form className="timeline-form" data-dirty={dirty} onSubmit={async (event) => {
      event.preventDefault();
      if (!dirty || saving) return;
      setSaving(true);
      try {
        await onAdd({ note: note.trim(), isChecked: checklist ? false : null });
        setNote('');
        if (input.current?.form?.contains(document.activeElement)) input.current.focus({ preventScroll: true });
      } catch {
        // useTaskNotes reports the failure. Keep the draft for retry.
      } finally {
        setSaving(false);
      }
    }}>
      <textarea
        ref={input}
        aria-label={t('note')}
        readOnly={saving}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder={t('addNotePlaceholder')}
        rows={2}
        value={note}
      />
      <div className="timeline-form-footer">
        <label className="note-checkbox-option">
          <input type="checkbox" checked={checklist} onChange={(event) => setChecklist(event.target.checked)} />
          {t('addCheckbox')}
        </label>
        <button className="paper-action paper-action--primary" disabled={!dirty || saving} type="submit">
          <Icon name="plus" />
          {saving ? t('saving') : t('addEntry')}
        </button>
      </div>
    </form>
  );
}

function NoteEntry({
  entry, task, readOnly, onDirtySourceChange, onQueueDeleteTimelineEntry,
  onUndoDeleteTimelineEntry, onUpdateTimelineEntry, pendingDeletedNoteIds, t,
}: TimelineProps & { entry: TaskTimelineEntryResponse; onDirtySourceChange: ReportDirty }) {
  const isPendingDelete = pendingDeletedNoteIds.includes(entry.id);
  const [draft, setDraft] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const cancelEdit = useRef(false);
  const [pendingCheck, setPendingCheck] = useState<boolean | null>(null);
  const checked = pendingCheck ?? entry.isChecked;
  const dirty = !readOnly && draft !== null && draft !== entry.details;
  const fields = task.template?.fields.filter((field) => field.scope === 'Entry' &&
    entry.fieldValues.some((value) => value.fieldDefinitionId === field.id)) ?? [];

  useEffect(() => {
    onDirtySourceChange(entry.id, dirty);
    return () => onDirtySourceChange(entry.id, false);
  }, [entry.id, dirty, onDirtySourceChange]);

  async function save() {
    if (readOnly || saving) return;
    if (!draft?.trim() || draft.trim() === entry.details) {
      setDraft(null);
      return;
    }
    setSaving(true);
    try {
      await onUpdateTimelineEntry(entry.id, { note: draft.trim() });
      setDraft(null);
    } catch {
      // Retain the editor on failure.
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="note-entry" data-pending-delete={isPendingDelete} data-checked={checked}>
      <span className="note-entry-time">
        <time dateTime={entry.occurredAt}>{formatDateTime(entry.occurredAt)}</time>
        {dirty && <span className="entry-unsaved-copy">{t('unsaved')}</span>}
        {saving && <span aria-label={t('saving')} className="entry-saving-copy" role="status" />}
      </span>
      <div className="note-content">
        {checked != null && (
          <input
            aria-label={entry.details ?? t('checklist')}
            type="checkbox"
            checked={checked}
            disabled={readOnly || isPendingDelete || pendingCheck !== null}
            onChange={async (event) => {
              const isChecked = event.target.checked;
              setPendingCheck(isChecked);
              try {
                await onUpdateTimelineEntry(entry.id, { isChecked });
              } catch {
                // Restore the last server value on failure.
              } finally {
                setPendingCheck(null);
              }
            }}
          />
        )}
        <div className="note-text">
          {!readOnly && draft !== null ? (
            <div className="note-edit" data-dirty={dirty}>
              <InlineTextEditor
                autoFocus
                aria-label={t('note')}
                readOnly={saving}
                onBlur={() => { if (!cancelEdit.current) void save(); }}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    cancelEdit.current = true;
                    setDraft(null);
                  } else if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void save();
                  }
                }}
                value={draft}
              />
            </div>
          ) : entry.details && (readOnly || isPendingDelete ? (
            <span className="note-body">{entry.details}</span>
          ) : (
            <button className="note-body" onClick={() => { cancelEdit.current = false; setDraft(entry.details); }} type="button">
              {entry.details}
            </button>
          ))}
          {fields.length > 0 && <FieldValueList fields={fields} fieldValues={entry.fieldValues} />}
        </div>
      </div>
      {!readOnly && (
        <div className="note-delete-cell">
          {isPendingDelete ? (
            <button
              className="icon-button note-undo-button"
              onClick={() => onUndoDeleteTimelineEntry(entry.id)}
              title={t('undo')}
              type="button"
            >
              <Icon name="undo" />
              <span className="sr-only">{t('undo')}</span>
            </button>
          ) : isConfirmingDelete ? (
            <div className="note-confirm-delete">
              <span>{t('confirmDelete')}</span>
              <button
                className="icon-button"
                onClick={() => {
                  onQueueDeleteTimelineEntry(entry.id);
                  setIsConfirmingDelete(false);
                }}
                title={t('deleteNote')}
                type="button"
              >
                <Icon name="check" />
              </button>
              <button
                className="icon-button"
                onClick={() => setIsConfirmingDelete(false)}
                title={t('keep')}
                type="button"
              >
                <Icon name="close" />
              </button>
            </div>
          ) : (
            <button
              className="icon-button note-delete-button"
              onClick={() => setIsConfirmingDelete(true)}
              title={t('deleteNote')}
              type="button"
            >
              <Icon name="close" />
            </button>
          )}
        </div>
      )}
    </li>
  );
}
