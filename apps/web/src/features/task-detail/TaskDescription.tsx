import { useState } from 'react';
import { InlineTextEditor } from '../../components/InlineTextEditor';
import type { Translate } from '../../localization';

export function TaskDescription({ description, readOnly, onSave, onDirty, t }: {
  description: string | null;
  readOnly: boolean;
  onSave: (value: string) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  t: Translate;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function close() {
    setDraft(null);
    onDirty(false);
  }

  if (readOnly) return description && <p className="task-description">{description}</p>;
  if (draft === null) {
    return (
      <button className="task-description" data-empty={!description} type="button" onClick={() => setDraft(description ?? '')}>
        {description || t('addDescription')}
      </button>
    );
  }

  const dirty = draft !== (description ?? '');
  return (
    <form className="description-editor" onSubmit={async (event) => {
      event.preventDefault();
      if (saving) return;
      setSaving(true);
      try {
        if (draft.trim() !== (description ?? '')) await onSave(draft.trim());
        close();
      } catch {
        // The parent reports the error. Leave the draft available.
      } finally {
        setSaving(false);
      }
    }}>
      <InlineTextEditor
        autoFocus
        aria-label={t('taskDescription')}
        onBlur={() => { if (!dirty) close(); }}
        value={draft}
        disabled={saving}
        onChange={(event) => {
          setDraft(event.target.value);
          onDirty(event.target.value !== (description ?? ''));
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.stopPropagation();
            close();
          }
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) event.currentTarget.form?.requestSubmit();
        }}
      />
      {dirty && (
        <div>
          <button type="submit" disabled={saving}>{t('save')}</button>
          <button type="button" disabled={saving} onClick={close}>{t('cancel')}</button>
        </div>
      )}
    </form>
  );
}
