import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatDateTime } from '../../appUtils';
import { Icon } from '../../components/Icon';
import { getSyncStatusLabel } from './syncStatus';
import type { Translate } from '../../localization';
import type {
  SyncHeaderConflict, SyncWorkspaceWithCloudRequest, SyncWorkspaceWithCloudResponse, TaskSyncStateResponse,
} from '../../types';
import './TaskSyncDialog.css';

export type RequestTaskSync = (request: SyncWorkspaceWithCloudRequest) => Promise<SyncWorkspaceWithCloudResponse>;

interface TaskSyncDialogProps {
  state: TaskSyncStateResponse;
  taskItemId: string;
  title: string;
  connected: boolean;
  onSync: RequestTaskSync;
  onClose: () => void;
  t: Translate;
}

export function TaskSyncDialog({ state, taskItemId, title, connected, onSync, onClose, t }: TaskSyncDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<SyncHeaderConflict | null>(null);
  const [message, setMessage] = useState('');
  const conflict = state.status === 'Conflict';
  const failed = state.status === 'SyncFailed';

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function run(request: SyncWorkspaceWithCloudRequest) {
    setBusy(true);
    setMessage('');
    setPreview(null);
    try {
      const response = await onSync(request);
      if (request.previewTaskItemId) {
        if (response.headerConflict?.taskItemId === taskItemId) setPreview(response.headerConflict);
        else setMessage(t('syncNoPreview'));
        return;
      }
      const next = response.taskStates.find((item) => item.taskItemId === taskItemId);
      if (next?.status === 'Synced') onClose();
      else if (request.headerResolution) setMessage(t('syncNotResolved'));
      else if (!next) setMessage(t('syncFailedHelp'));
    } catch {
      setMessage(t(request.headerResolution ? 'syncNotResolved' : 'syncFailedHelp'));
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="task-sync-dialog"
      aria-labelledby="sync-task-title"
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div>
        <header>
          <div>
            <p>{t('cloudSync')} · {title}</p>
            <h2 id="sync-task-title">{getSyncStatusLabel(state.status, t)}</h2>
          </div>
          <button className="ink-icon" type="button" aria-label={t('close')} disabled={busy} onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="task-sync-body">
          {state.lastSyncedAt && <p>{t('syncLastSynced')} · {formatDateTime(state.lastSyncedAt)}</p>}
          {state.lastAttemptedAt && state.status !== 'Synced' &&
            <p>{t('syncLastAttempt')} · {formatDateTime(state.lastAttemptedAt)}</p>}
          {failed && <p>{t('syncFailedHelp')}</p>}
          <p role="status">{busy ? t('syncing') : message}</p>
          {!connected ? <p>{t('cloudAccountRequiredForSync')}</p> : conflict && preview ? (
            <CompareHeaders
              t={t}
              preview={preview}
              onApply={(choice) => void run({
                pushLocalChanges: true,
                pullRemoteChanges: true,
                headerResolution: {
                  taskItemId, choice, localVersion: preview.localVersion, remoteVersion: preview.remoteVersion,
                },
              })}
            />
          ) : (
            <div className="sync-actions">
              {conflict && (
                <button className="paper-action paper-action--primary" disabled={busy} type="button"
                  onClick={() => void run({ previewTaskItemId: taskItemId, pushLocalChanges: false, pullRemoteChanges: false })}>
                  <Icon name="compare" /> {t('syncReview')}
                </button>
              )}
              {(conflict || failed || state.status === 'Pending') && (
                <button className={conflict ? 'paper-action' : 'paper-action paper-action--primary'} disabled={busy} type="button"
                  onClick={() => void run({ pushLocalChanges: true, pullRemoteChanges: true })}>
                  <Icon name="refresh" /> {t(conflict || failed ? 'syncRetryBoard' : 'syncBoard')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

function CompareHeaders({ preview, onApply, t }: {
  preview: SyncHeaderConflict;
  onApply: (choice: 'Local' | 'Remote') => void;
  t: Translate;
}) {
  const [choice, setChoice] = useState<'Local' | 'Remote' | null>(null);
  const fields = [
    ['title', 'sortTitle'], ['description', 'taskDescription'], ['status', 'status'],
    ['category', 'category'], ['color', 'color'], ['followUpAt', 'followUp'],
  ] as const;
  const sides = [['Local', 'syncHere', preview.local], ['Remote', 'syncRemote', preview.remote]] as const;
  const differences = fields.filter(([key]) => preview.local[key] !== preview.remote[key]);
  if (!differences.length) return <p>{t('syncNoPreview')}</p>;
  return (
    <fieldset className="sync-compare">
      <legend>{t('syncChoose')}</legend>
      {differences.map(([key, label]) => (
        <div key={key} className="sync-difference">
          <strong>{t(label)}</strong>
          {sides.map(([side, source, values]) => {
            const value = values[key];
            return (
              <div key={side} data-chosen={side === choice}>
                <b>{t(source)}</b>
                {value ? key === 'followUpAt' ? formatDateTime(value) : value : <em>{t('syncEmpty')}</em>}
              </div>
            );
          })}
        </div>
      ))}
      <div className="sync-actions">
        {sides.map(([side, source]) => (
          <label key={side}>
            <input type="radio" name="version" checked={choice === side} onChange={() => setChoice(side)} />
            {t(source)}
          </label>
        ))}
        <button className="paper-action paper-action--primary" type="button" disabled={!choice}
          onClick={() => choice && onApply(choice)}>
          {t('syncUseVersion')}
        </button>
      </div>
    </fieldset>
  );
}
