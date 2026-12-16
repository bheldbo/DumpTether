import { isDesktopRuntime } from './clientRuntime';
import type {
  ProjectResponse,
  SavedViewResponse,
  SyncRootResponse,
  TaskItemSummaryResponse,
  WorkspaceInvitationResponse,
  WorkspaceMemberResponse,
  WorkspaceResponse,
} from './types';

export interface CachedWorkspaceSnapshot {
  currentViewId: string | null;
  knownStatuses: string[];
  projects: ProjectResponse[];
  savedViews: SavedViewResponse[];
  taskColorOptions: string[];
  taskItems: TaskItemSummaryResponse[];
  syncRoots: SyncRootResponse[];
  viewCounts: Record<string, number>;
  workspace: WorkspaceResponse | null;
  workspaceInvitations: WorkspaceInvitationResponse[];
  workspaceMembers: WorkspaceMemberResponse[];
  workspaces: WorkspaceResponse[];
}

const workspaceSnapshotMemoryCache = new Map<string, CachedWorkspaceSnapshot>();
const cachePrefix = 'dumptether.cache.v2.';

// Different cloud accounts can use the same local desktop identity. Remove
// snapshots from older builds and let the local API authorize each new read.
if (isDesktopRuntime()) {
  try {
    for (let index = window.sessionStorage.length - 1; index >= 0; index--) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(cachePrefix)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // A webview can block storage. Desktop reads and writes stay disabled.
  }
}

export function buildWorkspaceCacheKey(workspaceId: string, viewId: string, userId: string) {
  return `${cachePrefix}${userId}.${workspaceId}.${viewId}`;
}

export function readCachedWorkspaceSnapshot(key: string): CachedWorkspaceSnapshot | null {
  if (isDesktopRuntime()) return null;

  const memorySnapshot = workspaceSnapshotMemoryCache.get(key);
  if (memorySnapshot) {
    return memorySnapshot;
  }

  const storedValue = window.sessionStorage.getItem(key);

  if (!storedValue) {
    return null;
  }

  try {
    const parsed = JSON.parse(storedValue) as CachedWorkspaceSnapshot & {
      cachedAt?: string;
    };
    workspaceSnapshotMemoryCache.set(key, parsed);
    return parsed;
  } catch {
    window.sessionStorage.removeItem(key);
    return null;
  }
}

export function writeCachedWorkspaceSnapshot(key: string, snapshot: CachedWorkspaceSnapshot) {
  if (isDesktopRuntime()) return;

  workspaceSnapshotMemoryCache.set(key, snapshot);
  window.sessionStorage.setItem(
    key,
    JSON.stringify({
      ...snapshot,
      cachedAt: new Date().toISOString(),
    }),
  );
}
