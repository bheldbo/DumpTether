import { getSyncStatusLabel } from '../features/sync/syncStatus';
import { formatDateTime } from '../appUtils';
import { type Translate } from '../localization';
import type { TaskSyncStateResponse } from '../types';
import { Icon } from './Icon';

interface TaskSyncIndicatorProps {
  onInspect?: () => void;
  syncState: TaskSyncStateResponse | null | undefined;
  t: Translate;
}

export function TaskSyncIndicator({ onInspect, syncState, t }: TaskSyncIndicatorProps) {
  if (!syncState || (!onInspect && syncState.status === 'LocalOnly' && !syncState.lastSyncedAt)) {
    return null;
  }

  const label = getSyncLabel(syncState, t);
  const { status } = syncState;
  const icon = status === 'Pending' ? 'clock'
    : status === 'Conflict' ? 'compare'
    : status === 'SyncFailed' ? 'alert'
    : status === 'LocalOnly' ? 'note' : 'cloud';

  if (onInspect) {
    return (
      <button
        className="task-sync-indicator"
        data-state={syncState.status}
        onClick={onInspect}
        aria-haspopup="dialog"
        aria-label={`${t('cloudSync')} · ${label}`}
        title={label}
        type="button"
      >
        <Icon name={icon} />
        {status !== 'Synced' && <span>{getSyncStatusLabel(status, t)}</span>}
      </button>
    );
  }

  return (
    <span
      className="task-sync-indicator"
      data-state={syncState.status}
      title={label}
    >
      <Icon name={icon} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function getSyncLabel(syncState: TaskSyncStateResponse, t: Translate) {
  const parts = [getSyncStatusLabel(syncState.status, t)];

  if (syncState.lastSyncedAt) {
    parts.push(`${t('syncLastSynced')}: ${formatDateTime(syncState.lastSyncedAt)}`);
  }

  if (syncState.lastAttemptedAt && syncState.status !== 'Synced') {
    parts.push(`${t('syncLastAttempt')}: ${formatDateTime(syncState.lastAttemptedAt)}`);
  }

  return parts.join('\n');
}
