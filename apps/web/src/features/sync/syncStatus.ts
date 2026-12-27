import type { Translate } from '../../localization';

export function getSyncStatusLabel(status: string, t: Translate) {
  switch (status) {
    case 'Synced':
      return t('syncSynced');
    case 'Pending':
      return t('syncPending');
    case 'LocalOnly':
      return t('syncRootLocalOnly');
    case 'Conflict':
      return t('syncConflict');
    case 'Deleted':
      return t('syncDeleted');
    case 'SyncFailed':
      return t('syncFailed');
    default:
      return t('syncUnknown');
  }
}
