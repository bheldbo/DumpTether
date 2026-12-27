import {
  type CSSProperties,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ToastStack } from './components/ToastStack';
import { AuthLayout } from './features/auth/AuthLayout';
import {
  defaultAuthOptions,
  drawerQuery,
  maxSidebarWidth,
  minSidebarWidth,
  sidebarWidthStorageKey,
  statusOptionsStorageKey,
  workspaceStorageKey,
  type ConnectionStatus,
  type ToastMessage,
  type ToastTone,
  type WorkspaceMode,
  type StatusOption,
  languageStorageKey,
} from './appTypes';
import {
  clamp,
  findViewId,
  getErrorMessage,
  getInitialLanguage,
  getInitialMode,
  getInitialViewId,
  getInitialWorkspaceId,
  isAbortError,
  isOwnerRole,
  isSystemAllTasksWorkspace,
  isTaskShareWorkspace,
  pickSavedViewId,
  updateUrl,
} from './appUtils';
import {
  acceptShareLink,
  acceptIncomingWorkspaceInvitation,
  archiveTaskItem,
  ApiError,
  cancelAccountDeletion,
  getAccountNotificationPreferences,
  checkHealth,
  connectCloudSyncAccount,
  copyTaskItems,
  createProject,
  createTaskShareLink,
  createTaskShareLinks,
  createTaskItem,
  createSubtask,
  deleteSubtask,
  createWorkspace,
  createWorkspaceInvitation,
  deleteProject,
  deleteTaskItemsPermanently,
  deleteWorkspace,
  disconnectCloudSyncAccount,
  declineIncomingWorkspaceInvitation,
  developmentLogin,
  forgotPassword,
  getAccountDeletion,
  getCloudSyncAccount,
  getCurrentUser,
  guestLogin,
  getTaskItem,
  getWorkspace,
  leaveCurrentWorkspace,
  leaveTaskShare,
  leaveWorkspaceTaskShares,
  listProjects,
  listSavedViews,
  listWorkspaceSyncRoots,
  listWorkspaceInvitations,
  listWorkspaceMembers,
  listTaskItems,
  listSubtasks,
  listTaskViewCounts,
  listWorkspaces,
  loginUser,
  logoutUser,
  reopenTaskItem,
  reopenTaskItems,
  registerUser,
  requestAccountDeletion,
  resetPassword,
  reconcileCloudWorkspaces,
  removeWorkspaceMember,
  revokeAuthSession,
  revokeTaskShare,
  revokeWorkspaceInvitation,
  setCurrentWorkspaceId,
  setSessionToken,
  isTemporarySession,
  syncWorkspaceWithCloud,
  updateAccountNotificationPreferences,
  updateProject,
  updateTaskShareRole,
  updateTaskItem,
  updateWorkspace,
  updateWorkspaceById,
  updateWorkspaceMemberRole,
} from './api';
import './App.css';
import { loadAuthSession } from './features/auth/authSession';
import { Sidebar } from './features/navigation/Sidebar';
import {
  AccountPanel,
  AuthPanel,
  SettingsPanel,
} from './features/settings/AccountSettingsPanels';
import { ProductTourPage } from './features/tour/ProductTourPage';
import { useTaskNotes } from './features/timeline/useTaskNotes';
import { mergeTaskDetail } from './features/task-wall/mergeTaskDetail';
import { TaskBoard } from './features/task-wall/TaskBoard';
import { type CreateTaskItemOptions } from './features/task-wall/taskWallTypes';
import { useUnsavedTaskChanges } from './features/task-detail/useUnsavedTaskChanges';
import { startLiveUpdates, type LiveUpdateMessage } from './liveUpdates';
import { type Language, type Translate, translate } from './localization';
import {
  getPrimaryProjectIdForCategories,
  getTaskColors,
  joinTaskCategories,
  mergeColorOptions,
  splitTaskCategories,
  uniqueSorted,
} from './taskUtils';
import type {
  AuthClientOptionsResponse,
  AccountDeletionResponse,
  AccountNotificationPreferencesResponse,
  AuthSessionListItemResponse,
  CloudSyncAccountResponse,
  ConnectCloudAccountRequest,
  CurrentUserResponse,
  CreateTaskShareRequest,
  CreateTaskShareLinkRequest,
  CreateTaskItemRequest,
  CreateWorkspaceInvitationRequest,
  LoginUserRequest,
  ProjectResponse,
  RegisterUserRequest,
  ResetPasswordRequest,
  SavedViewResponse,
  TaskItemDetailResponse,
  TaskItemSummaryResponse,
  SyncWorkspaceWithCloudRequest,
  SyncWorkspaceWithCloudResponse,
  SyncRootResponse,
  TaskShareInboxResponse,
  WorkspaceInvitationInboxResponse,
  WorkspaceInvitationResponse,
  WorkspaceMemberResponse,
  UpdateAccountNotificationPreferencesRequest,
  UpdateProjectRequest,
  UpdateTaskShareRequest,
  UpdateTaskItemRequest,
  UpdateWorkspaceRequest,
  UpdateWorkspaceMemberRequest,
  WorkspaceResponse,
} from './types';
import {
  buildWorkspaceCacheKey,
  type CachedWorkspaceSnapshot,
  readCachedWorkspaceSnapshot,
  writeCachedWorkspaceSnapshot,
} from './workspaceCache';

const defaultStatusOptions: StatusOption[] = [
  { name: 'Active', color: '#bfe7d2' },
  { name: 'Waiting', color: '#fff1a8' },
  { name: 'Follow-up', color: '#a7d8ff' },
  { name: 'Blocked', color: '#ffc7c7' },
  { name: 'Done', color: '#d7dee8' },
];

function readStoredStatusOptions(): StatusOption[] {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(statusOptionsStorageKey) ?? 'null',
    );
    if (!Array.isArray(parsed)) {
      return defaultStatusOptions;
    }

    return parsed
      .map((value, index): StatusOption | null => {
        if (typeof value === 'string') {
          return { name: value, color: defaultStatusOptions[index]?.color ?? '#d7dee8' };
        }
        if (value && typeof value === 'object' &&
          typeof (value as StatusOption).name === 'string' &&
          typeof (value as StatusOption).color === 'string') {
          return value as StatusOption;
        }
        return null;
      })
      .filter((value): value is StatusOption => Boolean(value?.name.trim()));
  } catch {
    return defaultStatusOptions;
  }
}
function App() {
  const [savedViews, setSavedViews] = useState<SavedViewResponse[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceResponse[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null);
  const [projects, setProjects] = useState<ProjectResponse[]>([]);
  const [taskItems, setTaskItems] = useState<TaskItemSummaryResponse[]>([]);
  const [viewCounts, setViewCounts] = useState<Record<string, number>>({});
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberResponse[]>([]);
  const [workspaceInvitations, setWorkspaceInvitations] = useState<WorkspaceInvitationResponse[]>([]);
  const [syncRoots, setSyncRoots] = useState<SyncRootResponse[]>([]);
  const [configuredStatuses, setConfiguredStatuses] = useState<StatusOption[]>(
    readStoredStatusOptions,
  );
  const [knownStatuses, setKnownStatuses] = useState<string[]>([]);
  const [mode, setMode] = useState<WorkspaceMode>(getInitialMode);
  const [currentViewId, setCurrentViewId] = useState<string | null>(getInitialViewId);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedTaskWorkspaceId, setSelectedTaskWorkspaceId] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<TaskItemDetailResponse | null>(null);
  const [selectedTaskReturnTarget, setSelectedTaskReturnTarget] = useState<'wall' | 'parent'>('wall');
  const selectedTaskRef = useRef<TaskItemDetailResponse | null>(null);
  const [sidebarIsCollapsed, setSidebarIsCollapsed] = useState(
    () => window.matchMedia(drawerQuery).matches,
  );
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const storedWidth = Number(window.localStorage.getItem(sidebarWidthStorageKey) ?? 272);
    return Number.isFinite(storedWidth)
      ? clamp(storedWidth, minSidebarWidth, maxSidebarWidth)
      : 272;
  });
  const [settingsIsOpen, setSettingsIsOpen] = useState(false);
  const [accountIsOpen, setAccountIsOpen] = useState(false);
  const [accountDeletion, setAccountDeletion] = useState<AccountDeletionResponse | null>(null);
  const [accountNotificationPreferences, setAccountNotificationPreferences] =
    useState<AccountNotificationPreferencesResponse | null>(null);
  const [resetPasswordToken, setResetPasswordToken] = useState<string | null>(() => {
    const fragment = window.location.hash;
    return fragment.startsWith('#reset-password=')
      ? decodeURIComponent(fragment.slice('#reset-password='.length))
      : null;
  });
  const [authOptions, setAuthOptions] =
    useState<AuthClientOptionsResponse>(defaultAuthOptions);
  const [currentUser, setCurrentUser] = useState<CurrentUserResponse | null>(null);
  const [authSessions, setAuthSessions] = useState<AuthSessionListItemResponse[]>([]);
  const [incomingWorkspaceInvitations, setIncomingWorkspaceInvitations] =
    useState<WorkspaceInvitationInboxResponse[]>([]);
  const [incomingTaskShares, setIncomingTaskShares] = useState<TaskShareInboxResponse[]>([]);
  const processedWorkspaceInviteTokenRef = useRef<string | null>(null);
  const processedOAuthErrorRef = useRef<string | null>(null);
  const [localDesktopSessionIsActive, setLocalDesktopSessionIsActive] = useState(false);
  const [cloudSyncAccount, setCloudSyncAccount] = useState<CloudSyncAccountResponse | null>(null);
  const [temporarySessionIsActive, setTemporarySessionIsActive] = useState(isTemporarySession);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('checking');
  const [lastPingedAt, setLastPingedAt] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [language, setLanguage] = useState<Language>(getInitialLanguage);
  const toastSequenceRef = useRef(0);
  const recentToastRef = useRef<{
    message: string;
    tone: ToastTone;
    shownAt: number;
  } | null>(null);
  const liveConnectionToastAtRef = useRef(0);
  const cloudSyncFailureToastAtRef = useRef(0);
  const cloudSyncInFlightRef = useRef<Set<string>>(new Set());
  const cloudSyncPendingRef = useRef<Set<string>>(new Set());
  const cloudCatalogReconcileInFlightRef = useRef(false);
  const cloudSyncRetryAfterRef = useRef<Map<string, number>>(new Map());
  const syncRootsRef = useRef<SyncRootResponse[]>([]);
  const performBackgroundCloudSyncRef = useRef<(workspaceId: string) => Promise<void>>(
    async () => {},
  );
  const reconcileCloudWorkspaceCatalogRef = useRef<() => Promise<void>>(
    async () => {},
  );
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(
    getInitialWorkspaceId,
  );
  const [taskColorOptions, setTaskColorOptions] = useState<string[]>([]);
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(true);
  const [isRefreshingWorkspace, setIsRefreshingWorkspace] = useState(false);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [hasBootstrapped, setHasBootstrapped] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const workspaceLoadAbortRef = useRef<AbortController | null>(null);
  const workspaceLoadSequenceRef = useRef(0);
  const workspaceMutationSequenceRef = useRef(0);
  const t = useCallback<Translate>((key) => translate(language, key), [language]);
  const {
    confirmNavigation: confirmTaskNavigation,
    hasUnsavedChangesNow: taskHasUnsavedChanges,
    setHasUnsavedChanges: setTaskHasUnsavedChanges,
  } = useUnsavedTaskChanges(t('discardUnsavedChanges'));
  const statusOptions = useMemo(
    () => uniqueSorted([...configuredStatuses.map((status) => status.name), ...knownStatuses]),
    [configuredStatuses, knownStatuses],
  );
  const statusColors = useMemo(
    () => Object.fromEntries(configuredStatuses.map((status) => [status.name, status.color])),
    [configuredStatuses],
  );
  const accountNotificationCount = incomingWorkspaceInvitations.length + incomingTaskShares.length;
  const workspaceAccessIsEnabled = !authOptions.requiresAuthentication || currentUser !== null;

  useEffect(() => {
    selectedTaskRef.current = selectedTask;
  }, [selectedTask]);
  const applyTaskUpdate = useCallback((updated: TaskItemDetailResponse) => {
    setSelectedTask((currentTask) =>
      currentTask?.id === updated.id && updated.lastTouchedAt >= currentTask.lastTouchedAt ? updated : currentTask,
    );
    workspaceMutationSequenceRef.current += 1;
    setTaskItems((currentItems) => currentItems.map((item) => mergeTaskDetail(item, updated)));
  }, []);

  useEffect(() => {
    syncRootsRef.current = syncRoots;
  }, [syncRoots]);

  useEffect(() => {
    const mobileSidebarQuery = window.matchMedia(drawerQuery);
    const handleViewportChange = (event: MediaQueryListEvent) => {
      setSidebarIsCollapsed(event.matches);
    };

    mobileSidebarQuery.addEventListener('change', handleViewportChange);

    return () => mobileSidebarQuery.removeEventListener('change', handleViewportChange);
  }, []);

  const currentView = useMemo(
    () => savedViews.find((view) => view.id === currentViewId) ?? null,
    [currentViewId, savedViews],
  );
  const cleanupWorkspaces = useMemo(
    () => workspaces.filter((candidate) =>
      !isSystemAllTasksWorkspace(candidate) &&
      currentUser?.workspaces.some((membership) =>
        membership.id === candidate.id &&
        membership.accessKind !== 'TaskShare' &&
        isOwnerRole(membership.role)) === true),
    [currentUser, workspaces],
  );
  const cloudLinkedWorkspaceIds = useMemo(
    () => syncRoots
      .filter((root) => Boolean(root.remoteWorkspaceId))
      .map((root) => root.localWorkspaceId),
    [syncRoots],
  );
  const selectedTaskRequestWorkspaceId = selectedTaskWorkspaceId ??
    selectedTask?.workspaceId ??
    taskItems.find((taskItem) => taskItem.id === selectedTaskId)?.workspaceId ??
    selectedWorkspaceId;
  const cloudSyncSelectionRef = useRef({
    taskId: selectedTaskId,
    taskWorkspaceId: selectedTaskRequestWorkspaceId,
    isOverview: Boolean(workspace && isSystemAllTasksWorkspace(workspace)),
    viewId: currentViewId,
    workspaceId: selectedWorkspaceId,
  });
  cloudSyncSelectionRef.current = {
    taskId: selectedTaskId,
    taskWorkspaceId: selectedTaskRequestWorkspaceId,
    isOverview: Boolean(workspace && isSystemAllTasksWorkspace(workspace)),
    viewId: currentViewId,
    workspaceId: selectedWorkspaceId,
  };

  const showToast = useCallback((message: string, tone: ToastMessage['tone'] = 'info') => {
    const now = Date.now();

    if (
      recentToastRef.current &&
      recentToastRef.current.message === message &&
      recentToastRef.current.tone === tone &&
      now - recentToastRef.current.shownAt < 1500
    ) {
      return;
    }

    recentToastRef.current = { message, tone, shownAt: now };
    toastSequenceRef.current += 1;
    const id = now + toastSequenceRef.current;
    const duration = tone === 'error' ? 12000 : 5200;
    setToasts((currentToasts) => [
      ...currentToasts.slice(-3),
      { id, message, tone },
    ]);
    window.setTimeout(() => {
      setToasts((currentToasts) => currentToasts.filter((toast) => toast.id !== id));
    }, duration);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((currentToasts) => currentToasts.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    if (errorMessage) {
      showToast(errorMessage, 'error');
    }
  }, [errorMessage, showToast]);

  const pingBackend = useCallback(async (showOfflineToast = false) => {
    const pingedAt = new Date().toISOString();

    try {
      await checkHealth();
      setConnectionStatus('online');
      setLastPingedAt(pingedAt);
    } catch {
      setConnectionStatus('offline');
      setLastPingedAt(pingedAt);
      if (showOfflineToast) {
        showToast(t('connectionLostToast'), 'error');
      }
    }
  }, [showToast, t]);

  const desktopCatalogRef = useRef<WorkspaceResponse[]>([]);
  const cloudSessionVersion = useRef(0);
  const pruneDesktopCatalog = useCallback((allowedIds: Set<string>) => {
    const previous = desktopCatalogRef.current;
    setCurrentUser((user) => {
      if (!user || user.workspaces.every((board) => allowedIds.has(board.id))) return user;
      return { ...user, workspaces: user.workspaces.filter((board) => allowedIds.has(board.id)) };
    });
    if (previous.every((board) => allowedIds.has(board.id))) return;
    desktopCatalogRef.current = previous.filter((board) => allowedIds.has(board.id));
    setWorkspaces(desktopCatalogRef.current);
    setTaskItems((items) => items.filter((item) => allowedIds.has(item.workspaceId)));
    setKnownStatuses([]);
    setTaskColorOptions([]);
    setViewCounts({});
    const selection = cloudSyncSelectionRef.current;
    if (selection.taskWorkspaceId && !allowedIds.has(selection.taskWorkspaceId)) {
      setSelectedTaskId(null);
      setSelectedTaskWorkspaceId(null);
      setSelectedTask(null);
      setIsLoadingDetail(false);
      setTaskHasUnsavedChanges(false);
    }
    if (selection.workspaceId && !allowedIds.has(selection.workspaceId)) {
      setCurrentWorkspaceId(null);
      window.localStorage.removeItem(workspaceStorageKey);
      setWorkspace(null);
      setSelectedWorkspaceId(null);
      setSavedViews([]);
      setProjects([]);
      setWorkspaceMembers([]);
      setWorkspaceInvitations([]);
    }
  }, [setTaskHasUnsavedChanges]);

  const invalidateCloudImports = useCallback((allowedIds?: Set<string>) => {
    cloudSessionVersion.current += 1;
    workspaceLoadAbortRef.current?.abort();
    cloudSyncPendingRef.current.clear();
    cloudSyncRetryAfterRef.current.clear();
    const imports = new Set(syncRootsRef.current
      .filter((root) => root.origin === 'CloudImported' || root.origin === 2)
      .map((root) => root.localWorkspaceId));
    pruneDesktopCatalog(allowedIds ?? new Set(desktopCatalogRef.current
      .filter((board) => !imports.has(board.id)).map((board) => board.id)));
    syncRootsRef.current = [];
    setSyncRoots([]);
  }, [pruneDesktopCatalog]);

  const loadAuth = useCallback(async () => {
    setIsLoadingAuth(true);
    const version = cloudSessionVersion.current;

    try {
      const session = await loadAuthSession();
      const account = session.localDesktopSessionIsActive ? await getCloudSyncAccount() : null;
      if (version !== cloudSessionVersion.current) return;
      if (session.localDesktopSessionIsActive) {
        pruneDesktopCatalog(new Set(session.currentUser?.workspaces.map((board) => board.id)));
      }
      setAuthOptions(session.authOptions);
      setAuthSessions(session.authSessions);
      setConnectionStatus('online');
      setCurrentUser(session.currentUser);
      setIncomingWorkspaceInvitations(session.incomingWorkspaceInvitations);
      setIncomingTaskShares(session.incomingTaskShares);
      setLocalDesktopSessionIsActive(session.localDesktopSessionIsActive);
      setCloudSyncAccount(account);
      setTemporarySessionIsActive(session.temporarySessionIsActive);
      if (
        session.currentUser &&
        !session.localDesktopSessionIsActive &&
        !session.temporarySessionIsActive &&
        session.authOptions.accountDeletionEnabled
      ) {
        try {
          setAccountDeletion(await getAccountDeletion());
        } catch (error) {
          setAccountDeletion(null);
          showToast(getErrorMessage(error), 'error');
        }
      } else {
        setAccountDeletion(null);
      }
      if (
        session.currentUser &&
        !session.localDesktopSessionIsActive &&
        !session.temporarySessionIsActive
      ) {
        try {
          setAccountNotificationPreferences(await getAccountNotificationPreferences());
        } catch {
          setAccountNotificationPreferences(null);
        }
      } else {
        setAccountNotificationPreferences(null);
      }
      setErrorMessage(null);
    } catch (error) {
      if (version !== cloudSessionVersion.current) return;
      if (desktopCatalogRef.current.length) invalidateCloudImports();
      setConnectionStatus('offline');
      setCloudSyncAccount(null);
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsLoadingAuth(false);
    }
  }, [invalidateCloudImports, pruneDesktopCatalog, showToast]);

  // Refresh account settings without unmounting an open local task editor.
  const refreshDesktopMemberships = useCallback(async () => {
    const version = cloudSessionVersion.current;
    try {
      const user = await getCurrentUser();
      if (version === cloudSessionVersion.current) setCurrentUser(user);
    } catch (error) {
      if (version === cloudSessionVersion.current) showToast(getErrorMessage(error), 'warning');
    }
  }, [showToast]);

  const applyWorkspaceSnapshot = useCallback((
    snapshot: CachedWorkspaceSnapshot,
    fallbackWorkspaceId: string | null,
  ) => {
    setWorkspaces(snapshot.workspaces);
    setWorkspace(snapshot.workspace);
    setSelectedWorkspaceId(snapshot.workspace?.id ?? fallbackWorkspaceId);
    setSavedViews(snapshot.savedViews);
    setProjects(snapshot.projects);
    setWorkspaceMembers(snapshot.workspaceMembers ?? []);
    setWorkspaceInvitations(snapshot.workspaceInvitations ?? []);
    setSyncRoots(snapshot.syncRoots ?? []);
    setTaskColorOptions(snapshot.taskColorOptions);
    setKnownStatuses(snapshot.knownStatuses);
    setCurrentViewId(snapshot.currentViewId);
    setTaskItems(snapshot.taskItems);
    setViewCounts(snapshot.viewCounts);
  }, []);

  const loadWorkspace = useCallback(
    async (
      preferredViewId: string | null = currentViewId,
      preferredWorkspaceId: string | null = selectedWorkspaceId,
      options: { force?: boolean; silent?: boolean } = {},
    ) => {
      const showLoading = !options.silent;
      const loadSequence = workspaceLoadSequenceRef.current + 1;
      const mutationSequenceAtStart = workspaceMutationSequenceRef.current;
      workspaceLoadSequenceRef.current = loadSequence;
      workspaceLoadAbortRef.current?.abort();

      const controller = new AbortController();
      workspaceLoadAbortRef.current = controller;
      const isCurrentLoad = () =>
        workspaceLoadSequenceRef.current === loadSequence &&
        !controller.signal.aborted;
      let cachedSnapshotWasUsed = false;

      if (showLoading) {
        setIsLoadingWorkspace(true);
      }
      setIsRefreshingWorkspace(false);

      try {
        const cacheIdentity = currentUser?.user.id ?? 'anonymous';
        const cacheWorkspaceId = preferredWorkspaceId ?? 'default';
        const cacheViewId = preferredViewId ?? 'default';
        const workspaceCacheKey = buildWorkspaceCacheKey(
          cacheWorkspaceId,
          cacheViewId,
          cacheIdentity,
        );

        if (!options.force) {
          const cachedSnapshot = readCachedWorkspaceSnapshot(workspaceCacheKey);
          if (cachedSnapshot) {
            applyWorkspaceSnapshot(cachedSnapshot, preferredWorkspaceId);
            cachedSnapshotWasUsed = true;
            if (showLoading) {
              setIsLoadingWorkspace(false);
            }
            setIsRefreshingWorkspace(true);
          }
        }

        const workspaceList = await listWorkspaces({
          signal: controller.signal,
          workspaceId: null,
        });
        if (!isCurrentLoad()) {
          return;
        }
        if (localDesktopSessionIsActive) {
          pruneDesktopCatalog(new Set(workspaceList.map((board) => board.id)));
        }
        const catalogRoots = localDesktopSessionIsActive
          ? await listWorkspaceSyncRoots({
              signal: controller.signal,
              workspaceId: null,
            })
          : [];
        const revokedCloudWorkspaceIds = new Set(
          catalogRoots
            .filter((root) =>
              root.status === 'AccessRevoked' &&
              (root.origin === 'CloudImported' || root.origin === 2))
            .map((root) => root.localWorkspaceId),
        );
        const visibleWorkspaceList = workspaceList.filter(
          (candidate) => !revokedCloudWorkspaceIds.has(candidate.id),
        );

        const effectiveWorkspaceId =
          preferredWorkspaceId &&
          visibleWorkspaceList.some((candidate) => candidate.id === preferredWorkspaceId)
            ? preferredWorkspaceId
            : visibleWorkspaceList[0]?.id ?? null;
        const workspaceRequestOptions = {
          workspaceId: effectiveWorkspaceId,
          signal: controller.signal,
        };

        if (!isCurrentLoad()) {
          return;
        }
        setCurrentWorkspaceId(effectiveWorkspaceId);
        window.localStorage.setItem(workspaceStorageKey, effectiveWorkspaceId ?? '');

        const [
          workspaceInfo,
          views,
          projectList,
          members,
          invitations,
          roots,
        ] = await Promise.all([
          getWorkspace(workspaceRequestOptions),
          listSavedViews(workspaceRequestOptions),
          listProjects(workspaceRequestOptions),
          listWorkspaceMembers(workspaceRequestOptions).catch(() => []),
          listWorkspaceInvitations(workspaceRequestOptions).catch(() => []),
          Promise.resolve(catalogRoots),
        ]);
        if (!isCurrentLoad()) {
          return;
        }

        const resolvedWorkspaceList = visibleWorkspaceList.some(
          (candidate) => candidate.id === workspaceInfo.id)
          ? visibleWorkspaceList
          : (await listWorkspaces({
              signal: controller.signal,
              workspaceId: null,
            })).filter((candidate) => !revokedCloudWorkspaceIds.has(candidate.id));
        const selectedViewId = pickSavedViewId(views, preferredViewId);
        const selectedView = views.find((view) => view.id === selectedViewId) ?? null;
        const workspaceIsSystemAllTasks = isSystemAllTasksWorkspace(workspaceInfo);
        const aggregateWorkspaces = workspaceIsSystemAllTasks
          ? resolvedWorkspaceList
          : [workspaceInfo];
        const aggregateTaskQuery = selectedView?.filter.archive === 'Archived' ||
          selectedView?.name.toLowerCase() === 'archive'
          ? { scope: 'Archive' as const }
          : { scope: 'Active' as const };
        const listAggregateTasks = async (query: Parameters<typeof listTaskItems>[0]) => {
          const taskLists = await Promise.all(
            aggregateWorkspaces.map((candidateWorkspace) =>
              listTaskItems(query, {
                signal: controller.signal,
                workspaceId: candidateWorkspace.id,
              }).catch((error) => {
                if (isAbortError(error)) {
                  throw error;
                }

                return [];
              })),
          );
          const taskItemsById = new Map<string, TaskItemSummaryResponse>();
          taskLists.flat().forEach((taskItem) => {
            taskItemsById.set(taskItem.id, taskItem);
          });

          return [...taskItemsById.values()];
        };
        const resolvedWorkspaceCacheKey = buildWorkspaceCacheKey(
          workspaceInfo.id,
          selectedViewId ?? 'default',
          cacheIdentity,
        );
        const [selectedTasks, viewCountResponses, allTasksForColors] = await Promise.all([
          workspaceIsSystemAllTasks
            ? listAggregateTasks(aggregateTaskQuery)
            : selectedViewId
              ? listTaskItems({ viewId: selectedViewId }, workspaceRequestOptions)
              : Promise.resolve([]),
          listTaskViewCounts(
            views.map((view) => view.id),
            workspaceRequestOptions,
          ),
          workspaceIsSystemAllTasks
            ? listAggregateTasks({ archive: 'All' })
            : listTaskItems({ archive: 'All' }, workspaceRequestOptions),
        ]);
        if (!isCurrentLoad()) {
          return;
        }

        const colorOptions = mergeColorOptions(getTaskColors(allTasksForColors));
        const statuses = uniqueSorted(allTasksForColors.map((taskItem) => taskItem.status));
        const counts = Object.fromEntries(
          viewCountResponses.map((viewCount) => [viewCount.viewId, viewCount.count]),
        );

        const allowedIds = new Set(resolvedWorkspaceList.map((board) => board.id));
        if (localDesktopSessionIsActive) {
          desktopCatalogRef.current = resolvedWorkspaceList;
          syncRootsRef.current = roots;
        }
        setWorkspaces(resolvedWorkspaceList);
        setWorkspace(workspaceInfo);
        setSelectedWorkspaceId(workspaceInfo.id);
        setSavedViews(views);
        setProjects(projectList);
        setWorkspaceMembers(members);
        setWorkspaceInvitations(invitations);
        setSyncRoots(roots);
        setTaskColorOptions(colorOptions);
        setKnownStatuses(statuses);
        setCurrentViewId(selectedViewId);
        setTaskItems((currentItems) => {
          if (workspaceMutationSequenceRef.current === mutationSequenceAtStart) {
            return selectedTasks;
          }

          const mergedItems = new Map(selectedTasks.map((taskItem) => [taskItem.id, taskItem]));
          currentItems.forEach((taskItem) => {
            if (localDesktopSessionIsActive && !allowedIds.has(taskItem.workspaceId)) return;
            const loadedTask = mergedItems.get(taskItem.id);
            if (!loadedTask || taskItem.lastTouchedAt >= loadedTask.lastTouchedAt) {
              mergedItems.set(taskItem.id, taskItem);
            }
          });
          return [...mergedItems.values()];
        });
        setViewCounts(counts);
        const snapshot = {
          currentViewId: selectedViewId,
          knownStatuses: statuses,
          projects: projectList,
          savedViews: views,
          syncRoots: roots,
          taskColorOptions: colorOptions,
          taskItems: selectedTasks,
          viewCounts: counts,
          workspace: workspaceInfo,
          workspaceInvitations: invitations,
          workspaceMembers: members,
          workspaces: resolvedWorkspaceList,
        };
        writeCachedWorkspaceSnapshot(workspaceCacheKey, snapshot);
        writeCachedWorkspaceSnapshot(resolvedWorkspaceCacheKey, snapshot);
        setErrorMessage(null);

        if (
          !options.silent && selectedTaskId &&
          !selectedTasks.some((taskItem) =>
            taskItem.id === selectedTaskId || taskItem.id === selectedTask?.parentTaskItemId) &&
          !taskHasUnsavedChanges()
        ) {
          setSelectedTaskId(null);
          setSelectedTaskWorkspaceId(null);
          setSelectedTask(null);
        }
      } catch (error) {
        if (!isCurrentLoad() || isAbortError(error)) {
          return;
        }

        setErrorMessage(getErrorMessage(error));
      } finally {
        if (isCurrentLoad()) {
          if (!cachedSnapshotWasUsed) {
            setIsLoadingWorkspace(false);
          }
          setIsRefreshingWorkspace(false);
        }
      }
    },
    [
      applyWorkspaceSnapshot,
      currentUser,
      currentViewId,
      localDesktopSessionIsActive,
      pruneDesktopCatalog,
      selectedTask,
      selectedTaskId,
      selectedWorkspaceId,
      taskHasUnsavedChanges,
    ],
  );

  useEffect(() => {
    void loadAuth();
  }, [loadAuth]);

  useEffect(() => {
    return () => {
      workspaceLoadAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (hasBootstrapped || isLoadingAuth) {
      return;
    }

    if (authOptions.requiresAuthentication && !currentUser) {
      setIsLoadingWorkspace(false);
      return;
    }

    setHasBootstrapped(true);
    void loadWorkspace(currentViewId);
  }, [
    authOptions.requiresAuthentication,
    currentUser,
    currentViewId,
    hasBootstrapped,
    isLoadingAuth,
    loadWorkspace,
  ]);

  useEffect(() => {
    document.documentElement.lang = language;
    window.localStorage.setItem(languageStorageKey, language);
  }, [language]);

  useEffect(() => {
    void pingBackend(false);
    const intervalId = window.setInterval(() => void pingBackend(true), 30000);

    return () => window.clearInterval(intervalId);
  }, [pingBackend]);

  useEffect(() => {
    if (!currentUser || temporarySessionIsActive) {
      return undefined;
    }

    let isDisposed = false;
    let detailRequest = 0;
    let reloadTimer: number | undefined;

    const scheduleWorkspaceReload = () => {
      if (reloadTimer) {
        window.clearTimeout(reloadTimer);
      }

      reloadTimer = window.setTimeout(() => {
        void loadWorkspace(currentViewId, selectedWorkspaceId, { force: true, silent: true });
      }, 250);
    };

    const handleLiveUpdate = (message: LiveUpdateMessage) => {
      if (message.eventName === 'CloudChangeAvailable') {
        if (message.workspaceId) {
          void performBackgroundCloudSyncRef.current(message.workspaceId);
        }
        return;
      }

      if (message.eventName === 'CloudCatalogChanged') {
        void reconcileCloudWorkspaceCatalogRef.current()
          .then(() => {
            syncRootsRef.current
              .filter((root) => Boolean(root.remoteWorkspaceId))
              .forEach((root) =>
                void performBackgroundCloudSyncRef.current(root.localWorkspaceId));
          });
        return;
      }

      if (
        message.eventName === 'TaskShared' ||
        message.eventName === 'WorkspaceCreated' ||
        message.eventName === 'WorkspaceUpdated' ||
        message.eventName === 'WorkspaceDeleted' ||
        message.eventName === 'WorkspaceInviteAccepted'
      ) {
        void loadAuth();
      }

      if (
        !selectedWorkspaceId ||
        (workspace && isSystemAllTasksWorkspace(workspace)) ||
        message.workspaceId === selectedWorkspaceId ||
        message.eventName === 'TaskShared' ||
        message.eventName === 'WorkspaceInviteAccepted'
      ) {
        scheduleWorkspaceReload();
      }

      if (selectedTaskId && (message.taskItemId === selectedTaskId ||
        selectedTaskRef.current?.subtaskPreviews?.some((child) => child.id === message.taskItemId))) {
        const request = ++detailRequest;
        const version = cloudSessionVersion.current;
        void getTaskItem(selectedTaskId, { workspaceId: selectedTaskRequestWorkspaceId })
          .then((taskItem) => {
            if (isDisposed || version !== cloudSessionVersion.current || request !== detailRequest || taskHasUnsavedChanges()) {
              return;
            }

            setSelectedTaskWorkspaceId(taskItem.workspaceId);
            setSelectedTask(taskItem);
          })
          .catch((error) => {
            if (isDisposed || version !== cloudSessionVersion.current || request !== detailRequest || taskHasUnsavedChanges()) {
              return;
            }

            if (!(error instanceof ApiError) || ![401, 403, 404].includes(error.status)) {
              if (!isAbortError(error)) showToast(getErrorMessage(error), 'error');
              return;
            }

            const missingTask = selectedTaskRef.current;
            if (missingTask?.parentTaskItemId) {
              setSelectedTaskId(missingTask.parentTaskItemId);
              setSelectedTaskWorkspaceId(missingTask.workspaceId);
              return;
            }

            setSelectedTaskId(null);
            setSelectedTaskWorkspaceId(null);
            setSelectedTask(null);
          });
      }
    };

    const subscription = startLiveUpdates(
      handleLiveUpdate,
      () => {
        if (isDisposed) {
          return;
        }

        const now = Date.now();
        if (now - liveConnectionToastAtRef.current > 15000) {
          liveConnectionToastAtRef.current = now;
          showToast(t('liveUpdatesDisconnected'), 'error');
        }
      },
      () => {
        void loadAuth();
        scheduleWorkspaceReload();
      },
    );
    if (selectedWorkspaceId) {
      void subscription.joinWorkspace(selectedWorkspaceId);
    }

    return () => {
      isDisposed = true;

      if (reloadTimer) {
        window.clearTimeout(reloadTimer);
      }

      void subscription.stop();
    };
  }, [
    currentUser,
    currentViewId,
    loadAuth,
    loadWorkspace,
    selectedTaskId,
    selectedTaskRequestWorkspaceId,
    selectedWorkspaceId,
    showToast,
    t,
    taskHasUnsavedChanges,
    temporarySessionIsActive,
    workspace,
  ]);

  const refreshAccessAfterSyncFailure = useCallback(async (version: number) => {
    try {
      const [account, boards] = await Promise.all([
        getCloudSyncAccount(),
        listWorkspaces({ workspaceId: null }),
      ]);
      if (version !== cloudSessionVersion.current) return;
      const allowed = new Set(boards.map((board) => board.id));
      if (!account?.isConnected || desktopCatalogRef.current.some((board) => !allowed.has(board.id))) {
        invalidateCloudImports(allowed);
        setCloudSyncAccount(account);
        void refreshDesktopMemberships();
      }
    } catch {
      // A transport failure alone cannot establish that the account was revoked.
    }
  }, [invalidateCloudImports, refreshDesktopMemberships]);

  const refreshAfterSync = useCallback(async (
    workspaceId: string, response: SyncWorkspaceWithCloudResponse, version: number, mutation: number,
  ) => {
    // A push or unchanged retry also updates the checkpoint. Avoid replacing a
    // newer local edit or interrupting an editor just to change its indicator.
    const selection = cloudSyncSelectionRef.current;
    if (mutation === workspaceMutationSequenceRef.current) {
      const byId = new Map(response.taskStates.map((state) => [state.taskItemId, state]));
      setTaskItems((items) => items.map((item) => {
        const syncState = item.workspaceId === workspaceId && byId.get(item.id);
        return syncState ? { ...item, syncState } : item;
      }));
      setSelectedTask((task) => {
        const syncState = task?.workspaceId === workspaceId && byId.get(task.id);
        return task && syncState ? { ...task, syncState } : task;
      });
    }

    if (!response.pulled && !response.updatedLocal) return;
    if (selection.workspaceId === workspaceId || selection.isOverview) {
      await loadWorkspace(selection.viewId, selection.workspaceId, { force: true, silent: true });
    }
    if (version !== cloudSessionVersion.current || taskHasUnsavedChanges() ||
      !selection.taskId || selection.taskWorkspaceId !== workspaceId) return;
    const sequence = workspaceMutationSequenceRef.current;
    const task = await getTaskItem(selection.taskId, { workspaceId });
    const current = cloudSyncSelectionRef.current;
    if (version === cloudSessionVersion.current && sequence === workspaceMutationSequenceRef.current &&
      current.taskId === task.id && current.taskWorkspaceId === workspaceId && !taskHasUnsavedChanges()) {
      setSelectedTask(task);
    }
  }, [loadWorkspace, taskHasUnsavedChanges]);

  const performBackgroundCloudSync = useCallback(async (workspaceId: string) => {
    const version = cloudSessionVersion.current;
    if (
      !localDesktopSessionIsActive ||
      !cloudSyncAccount?.isConnected
    ) {
      return;
    }

    const root = syncRootsRef.current.find(
      (candidate) =>
        candidate.localWorkspaceId === workspaceId &&
        candidate.status !== 'AccessRevoked' &&
        desktopCatalogRef.current.some((board) => board.id === workspaceId) &&
        Boolean(candidate.remoteWorkspaceId),
    );
    if (!root) {
      return;
    }

    if (
      cloudSyncInFlightRef.current.has(workspaceId) ||
      document.visibilityState === 'hidden' ||
      !navigator.onLine ||
      (cloudSyncRetryAfterRef.current.get(workspaceId) ?? 0) > Date.now()
    ) {
      cloudSyncPendingRef.current.add(workspaceId);
      return;
    }

    cloudSyncPendingRef.current.delete(workspaceId);
    cloudSyncInFlightRef.current.add(workspaceId);
    const mutation = workspaceMutationSequenceRef.current;
    try {
      const response = await syncWorkspaceWithCloud(workspaceId, {
        pushLocalChanges: true,
        pullRemoteChanges: true,
      });
      if (version !== cloudSessionVersion.current) return;
      setSyncRoots((currentRoots) => {
        const nextRoots = currentRoots.some((candidate) => candidate.id === response.root.id)
          ? currentRoots.map((candidate) =>
              candidate.id === response.root.id ? response.root : candidate)
          : [...currentRoots, response.root];
        syncRootsRef.current = nextRoots;
        return nextRoots;
      });
      cloudSyncRetryAfterRef.current.delete(workspaceId);

      try {
        const account = await getCloudSyncAccount();
        if (version !== cloudSessionVersion.current) return;
        setCloudSyncAccount(account);
        if (!account?.isConnected) {
          invalidateCloudImports();
          await loadWorkspace(undefined, undefined, { force: true });
          return;
        }
      } catch {
        // Sync succeeded; stale account presentation is less harmful than failing the sync.
      }

      await refreshAfterSync(workspaceId, response, version, mutation);
    } catch {
      if (version !== cloudSessionVersion.current) return;
      const now = Date.now();
      await refreshAccessAfterSyncFailure(version);
      if (version !== cloudSessionVersion.current) return;
      cloudSyncPendingRef.current.add(workspaceId);
      cloudSyncRetryAfterRef.current.set(workspaceId, now + 30000);
      if (now - cloudSyncFailureToastAtRef.current > 60000) {
        cloudSyncFailureToastAtRef.current = now;
        showToast(t('cloudSyncPaused'), 'warning');
      }
    } finally {
      cloudSyncInFlightRef.current.delete(workspaceId);
      if (
        cloudSyncPendingRef.current.has(workspaceId) &&
        !document.hidden &&
        navigator.onLine &&
        (cloudSyncRetryAfterRef.current.get(workspaceId) ?? 0) <= Date.now()
      ) {
        window.setTimeout(
          () => void performBackgroundCloudSyncRef.current(workspaceId),
          0,
        );
      }
    }
  }, [
    cloudSyncAccount?.isConnected,
    refreshAfterSync,
    refreshAccessAfterSyncFailure,
    invalidateCloudImports,
    loadWorkspace,
    localDesktopSessionIsActive,
    showToast,
    t,
  ]);

  const reconcileCloudWorkspaceCatalog = useCallback(async () => {
    if (
      !localDesktopSessionIsActive ||
      !cloudSyncAccount?.isConnected ||
      cloudCatalogReconcileInFlightRef.current ||
      document.visibilityState === 'hidden' ||
      !navigator.onLine
    ) {
      return;
    }

    cloudCatalogReconcileInFlightRef.current = true;
    const version = cloudSessionVersion.current;
    try {
      const response = await reconcileCloudWorkspaces({ workspaceId: null });
      if (version !== cloudSessionVersion.current) return;
      // Reconciliation reports sync state. The local API decides which boards
      // remain accessible, including when a role changed on an existing root.
      const boards = await listWorkspaces({ workspaceId: null });
      if (version !== cloudSessionVersion.current) return;
      const allowedIds = new Set(boards.map((board) => board.id));
      const lostAccess = desktopCatalogRef.current.some((board) => !allowedIds.has(board.id));
      const catalogChanged = lostAccess || boards.length !== desktopCatalogRef.current.length;
      if (lostAccess) invalidateCloudImports(allowedIds);
      const roots = response.roots.filter((root) => allowedIds.has(root.localWorkspaceId));
      setSyncRoots(roots);
      syncRootsRef.current = roots;

      if (response.imported > 0 || catalogChanged) {
        void refreshDesktopMemberships();
        await loadWorkspace(currentViewId, selectedWorkspaceId, {
          force: true,
          silent: true,
        });
      }
    } catch (error) {
      await refreshAccessAfterSyncFailure(version);
      if (version !== cloudSessionVersion.current) return;
      const now = Date.now();
      if (now - cloudSyncFailureToastAtRef.current > 60000) {
        cloudSyncFailureToastAtRef.current = now;
        showToast(`${t('cloudSyncPaused')}: ${getErrorMessage(error)}`, 'warning');
      }
    } finally {
      cloudCatalogReconcileInFlightRef.current = false;
    }
  }, [
    cloudSyncAccount?.isConnected,
    currentViewId,
    refreshAccessAfterSyncFailure,
    invalidateCloudImports,
    refreshDesktopMemberships,
    loadWorkspace,
    localDesktopSessionIsActive,
    selectedWorkspaceId,
    showToast,
    t,
  ]);
  performBackgroundCloudSyncRef.current = performBackgroundCloudSync;
  reconcileCloudWorkspaceCatalogRef.current = reconcileCloudWorkspaceCatalog;

  useEffect(() => {
    if (!localDesktopSessionIsActive || !cloudSyncAccount?.isConnected) return;
    const expiresAt = Date.parse(cloudSyncAccount.sessionExpiresAt);
    let timer: number;
    const checkExpiry = () => {
      const remaining = expiresAt - Date.now();
      if (remaining > 0) {
        timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
        return;
      }
      invalidateCloudImports();
      setCloudSyncAccount(null);
      void loadWorkspace(undefined, undefined, { force: true });
    };
    checkExpiry();
    return () => window.clearTimeout(timer);
  }, [cloudSyncAccount, invalidateCloudImports, loadWorkspace, localDesktopSessionIsActive]);

  useEffect(() => {
    if (!localDesktopSessionIsActive || !cloudSyncAccount?.isConnected) {
      return undefined;
    }

    let intervalTick = 0;
    const syncLinkedWorkspaces = (includeAll: boolean) => {
      if (document.visibilityState === 'hidden' || !navigator.onLine) {
        return;
      }

      const activeWorkspaceId = cloudSyncSelectionRef.current.workspaceId;
      syncRootsRef.current
        .filter((root) =>
          Boolean(root.remoteWorkspaceId) &&
          (includeAll || root.localWorkspaceId === activeWorkspaceId))
        .forEach((root) => void performBackgroundCloudSync(root.localWorkspaceId));
    };
    const resumeSync = () => {
      if (document.visibilityState === 'hidden') {
        return;
      }

      void reconcileCloudWorkspaceCatalog()
        .then(() => syncLinkedWorkspaces(false));
    };
    const initialTimer = window.setTimeout(() => {
      void reconcileCloudWorkspaceCatalog()
        .then(() => syncLinkedWorkspaces(true));
    }, 750);
    const interval = window.setInterval(() => {
      intervalTick += 1;
      if (intervalTick % 5 === 0) {
        void reconcileCloudWorkspaceCatalog();
      }
      syncLinkedWorkspaces(intervalTick % 5 === 0);
    }, 60000);
    window.addEventListener('online', resumeSync);
    document.addEventListener('visibilitychange', resumeSync);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener('online', resumeSync);
      document.removeEventListener('visibilitychange', resumeSync);
    };
  }, [
    cloudSyncAccount?.isConnected,
    localDesktopSessionIsActive,
    performBackgroundCloudSync,
    reconcileCloudWorkspaceCatalog,
  ]);

  useEffect(() => {
    if (mode !== 'tasks' || !selectedTaskId) {
      setSelectedTask(null);
      return;
    }

    let requestIsStale = false;
    const version = cloudSessionVersion.current;
    const controller = new AbortController();
    setIsLoadingDetail(true);

    getTaskItem(selectedTaskId, {
      workspaceId: selectedTaskRequestWorkspaceId,
      signal: controller.signal,
    })
      .then((taskItem) => {
        if (requestIsStale || (version !== cloudSessionVersion.current &&
          !desktopCatalogRef.current.some((board) => board.id === taskItem.workspaceId))) {
          return;
        }

        setSelectedTask(taskItem);
        setSelectedTaskWorkspaceId(taskItem.workspaceId);
        setTaskItems((currentItems) =>
          currentItems.map((currentItem) =>
            currentItem.id === taskItem.id
              ? {
                  ...currentItem,
                  lastViewedAt: taskItem.lastViewedAt,
                  lastTouchedAt: taskItem.lastTouchedAt,
                }
              : currentItem,
          ),
        );
        setErrorMessage(null);
      })
      .catch((error) => {
        if (!requestIsStale && !isAbortError(error)) {
          setErrorMessage(getErrorMessage(error));
        }
      })
      .finally(() => {
        if (!requestIsStale) {
          setIsLoadingDetail(false);
        }
      });

    return () => {
      requestIsStale = true;
      controller.abort();
    };
  }, [mode, selectedTaskId, selectedTaskRequestWorkspaceId]);

  const handleSelectSavedView = (viewId: string) => {
    if (!confirmTaskNavigation()) {
      return;
    }

    setMode('tasks');
    setCurrentViewId(viewId);
    setSelectedTaskId(null);
    setSelectedTaskWorkspaceId(null);
    updateUrl('tasks', viewId);
    void loadWorkspace(viewId);
  };

  const handleSelectWorkspace = (workspaceId: string) => {
    if (confirmTaskNavigation()) openWorkspace(workspaceId);
  };

  const openWorkspace = (workspaceId: string) => {
    setMode('tasks');
    setSelectedWorkspaceId(workspaceId);
    setCurrentViewId(null);
    setSelectedTaskId(null);
    setSelectedTaskWorkspaceId(null);
    setSelectedTask(null);
    updateUrl('tasks', null);
    void loadWorkspace(null, workspaceId);
  };

  const handleStartSidebarResize = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();

    const startX = event.clientX;
    const startWidth = sidebarWidth;

    const handlePointerMove = (moveEvent: globalThis.MouseEvent) => {
      const nextWidth = clamp(
        startWidth + moveEvent.clientX - startX,
        minSidebarWidth,
        maxSidebarWidth,
      );
      setSidebarWidth(nextWidth);
      window.localStorage.setItem(sidebarWidthStorageKey, nextWidth.toString());
    };

    const handlePointerUp = () => {
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseup', handlePointerUp);
    };

    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);
  };

  const handleCreateWorkspace = async (name: string) => {
    if (!workspaceAccessIsEnabled) {
      return;
    }

    try {
      setCurrentWorkspaceId(null);
      const created = await createWorkspace({ name: name.trim() });
      setWorkspaces((currentWorkspaces) => [...currentWorkspaces, created]);
      await loadAuth();
      handleSelectWorkspace(created.id);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleCreateWorkspaceInvitation = async (
    requestBody: CreateWorkspaceInvitationRequest,
  ) => {
    try {
      const created = await createWorkspaceInvitation(requestBody);
      setWorkspaceInvitations((currentInvitations) => [created, ...currentInvitations]);
      setErrorMessage(null);
      return created;
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleAcceptShareLink = useCallback(async (token: string) => {
    try {
      const accepted = await acceptShareLink({ token });
      await loadAuth();
      await loadWorkspace(null, accepted.workspaceId || selectedWorkspaceId, { force: true });
      showToast(t('workspaceInviteAccepted'), 'info');
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  }, [loadAuth, loadWorkspace, selectedWorkspaceId, showToast, t]);

  useEffect(() => {
    const nextUrl = new URL(window.location.href);
    const oauthError = nextUrl.searchParams.get('oauthError');
    if (!oauthError || processedOAuthErrorRef.current === oauthError) {
      return;
    }

    processedOAuthErrorRef.current = oauthError;
    setAccountIsOpen(true);
    showToast(
      oauthError === 'legal_acceptance_required'
        ? t('oauthLegalAcceptanceRequired')
        : t('microsoftSignInFailed'),
      'error',
    );
    nextUrl.searchParams.delete('oauthError');
    window.history.replaceState({}, '', nextUrl.toString());
  }, [showToast, t]);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const inviteToken = searchParams.get('shareToken') ?? searchParams.get('workspaceInvite');

    if (!currentUser || !inviteToken || processedWorkspaceInviteTokenRef.current === inviteToken) {
      return;
    }

    processedWorkspaceInviteTokenRef.current = inviteToken;
    void handleAcceptShareLink(inviteToken)
      .then(() => {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete('shareToken');
        nextUrl.searchParams.delete('workspaceInvite');
        window.history.replaceState({}, '', nextUrl.toString());
      })
      .catch(() => {
        processedWorkspaceInviteTokenRef.current = null;
      });
  }, [currentUser, handleAcceptShareLink]);

  const handleAcceptIncomingWorkspaceInvitation = async (id: string) => {
    try {
      await acceptIncomingWorkspaceInvitation(id);
      setIncomingWorkspaceInvitations((currentInvitations) =>
        currentInvitations.filter((invitation) => invitation.id !== id),
      );
      await loadAuth();
      await loadWorkspace(null, selectedWorkspaceId, { force: true });
      showToast(t('workspaceInviteAccepted'), 'info');
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleDeclineIncomingWorkspaceInvitation = async (id: string) => {
    try {
      await declineIncomingWorkspaceInvitation(id);
      setIncomingWorkspaceInvitations((currentInvitations) =>
        currentInvitations.filter((invitation) => invitation.id !== id),
      );
      showToast(t('workspaceInviteDeclined'), 'info');
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleLeaveTaskShare = async (shareId: string) => {
    if (
      selectedTask?.shares.some((share) => share.id === shareId) &&
      !confirmTaskNavigation()
    ) {
      return;
    }

    try {
      await leaveTaskShare(shareId);
      setIncomingTaskShares((currentShares) =>
        currentShares.filter((share) => share.shareId !== shareId),
      );
      if (selectedTask?.shares.some((share) => share.id === shareId)) {
        setSelectedTaskId(null);
        setSelectedTaskWorkspaceId(null);
        setSelectedTask(null);
      }
      await loadAuth();
      await loadWorkspace(currentViewId, selectedWorkspaceId, { force: true });
      showToast(t('taskShareLeft'), 'info');
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleRevokeWorkspaceInvitation = async (id: string) => {
    try {
      await revokeWorkspaceInvitation(id);
      setWorkspaceInvitations((currentInvitations) =>
        currentInvitations.filter((invitation) => invitation.id !== id),
      );
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  };

  const handleRemoveWorkspaceMember = async (userId: string) => {
    try {
      await removeWorkspaceMember(userId);
      setWorkspaceMembers((currentMembers) =>
        currentMembers.filter((member) => member.userId !== userId),
      );
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  };

  const handleUpdateWorkspaceMemberRole = async (
    userId: string,
    requestBody: UpdateWorkspaceMemberRequest,
  ) => {
    try {
      const updated = await updateWorkspaceMemberRole(userId, requestBody);
      setWorkspaceMembers((currentMembers) =>
        currentMembers.map((member) =>
          member.userId === updated.userId ? updated : member,
        ),
      );
      setErrorMessage(null);
      return updated;
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleLeaveWorkspaceAccess = async (workspaceId: string) => {
    const workspaceToLeave = workspaces.find((candidate) => candidate.id === workspaceId);

    if (selectedTask?.workspaceId === workspaceId && !confirmTaskNavigation()) {
      return;
    }

    try {
      if (workspaceToLeave && isTaskShareWorkspace(workspaceToLeave)) {
        await leaveWorkspaceTaskShares(workspaceId);
        setIncomingTaskShares((currentShares) =>
          currentShares.filter((share) => share.workspaceId !== workspaceId),
        );
      } else {
        setCurrentWorkspaceId(workspaceId);
        await leaveCurrentWorkspace();
      }

      if (selectedWorkspaceId === workspaceId) {
        setSelectedWorkspaceId(null);
        setSelectedTaskId(null);
        setSelectedTaskWorkspaceId(null);
        setSelectedTask(null);
      }

      await loadAuth();
      await loadWorkspace(null, null, { force: true });
      showToast(t('workspaceLeft'), 'info');
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  };

  const handleAuthenticated = async (userState: CurrentUserResponse) => {
    setCurrentUser(userState);
    setAuthSessions([
      {
        id: userState.session.id,
        sessionType: userState.session.sessionType,
        deviceName: userState.session.deviceName,
        createdAt: userState.session.createdAt,
        expiresAt: userState.session.expiresAt,
        lastSeenAt: userState.session.lastSeenAt,
        revokedAt: null,
        isCurrent: true,
      },
    ]);
    const isDesktopLocalSession =
      userState.session.sessionType === 'DesktopLocal' ||
        userState.session.sessionType === 2;
    const isTemporarySessionActive =
      !isDesktopLocalSession &&
      (userState.session.sessionType === 'Guest' ||
        userState.session.sessionType === 5 ||
        isTemporarySession());
    setLocalDesktopSessionIsActive(isDesktopLocalSession);
    setTemporarySessionIsActive(isTemporarySessionActive);
    if (
      !isDesktopLocalSession &&
      !isTemporarySessionActive &&
      authOptions.accountDeletionEnabled
    ) {
      try {
        setAccountDeletion(await getAccountDeletion());
      } catch {
        setAccountDeletion(null);
      }
    } else {
      setAccountDeletion(null);
    }
    const workspaceId = userState.workspaces[0]?.id ?? null;
    setSelectedWorkspaceId(workspaceId);
    setSelectedTaskId(null);
    setSelectedTaskWorkspaceId(null);
    setSelectedTask(null);
    setHasBootstrapped(true);
    await loadWorkspace(null, workspaceId);
  };

  const clearAuthenticatedClientState = () => {
    setSessionToken(null);
    setCurrentUser(null);
    setAuthSessions([]);
    setLocalDesktopSessionIsActive(false);
    setTemporarySessionIsActive(false);
    setAccountDeletion(null);
    setCurrentWorkspaceId(null);
    setSelectedWorkspaceId(null);
    setWorkspace(null);
    setWorkspaces([]);
    setWorkspaceMembers([]);
    setWorkspaceInvitations([]);
    setIncomingWorkspaceInvitations([]);
    setIncomingTaskShares([]);
    setSavedViews([]);
    setProjects([]);
    setTaskItems([]);
    setSelectedTaskId(null);
    setSelectedTaskWorkspaceId(null);
    setSelectedTask(null);
    window.localStorage.removeItem(workspaceStorageKey);
    setHasBootstrapped(false);
  };

  const handleLogin = async (requestBody: LoginUserRequest) => {
    if (!confirmTaskNavigation()) {
      return;
    }

    try {
      const loggedIn = await loginUser(requestBody);
      await handleAuthenticated(loggedIn);
      showToast(t('authLoggedIn'), 'info');
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleForgotPassword = async (email: string) => {
    try {
      await forgotPassword({ email });
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  const handleResetPassword = async (requestBody: ResetPasswordRequest) => {
    try {
      await resetPassword(requestBody);
      clearAuthenticatedClientState();
      showToast(t('passwordResetSuccess'), 'info');
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  const handleResetPasswordComplete = () => {
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    setResetPasswordToken(null);
  };

  const handleRegister = async (requestBody: RegisterUserRequest) => {
    try {
      const registered = await registerUser(requestBody);

      if (registered.emailConfirmationRequired) {
        showToast(t('emailConfirmationSent'), 'info');
        setErrorMessage(null);
        return registered;
      }

      const loggedIn = await loginUser({
        email: requestBody.email,
        password: requestBody.password,
        deviceName: 'web browser',
      });
      await handleAuthenticated(loggedIn);
      showToast(t('authRegistered'), 'info');
      setErrorMessage(null);
      return registered;
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleDevelopmentLogin = async () => {
    if (!confirmTaskNavigation()) {
      return;
    }

    try {
      const loggedIn = await developmentLogin();
      await handleAuthenticated(loggedIn);
      showToast(t('authLoggedIn'), 'info');
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleGuestLogin = async () => {
    if (!confirmTaskNavigation()) {
      return;
    }

    try {
      const loggedIn = await guestLogin();
      await handleAuthenticated(loggedIn);
      setTemporarySessionIsActive(true);
      showToast(t('guestModeToast'), 'warning');
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  const handleLogout = async () => {
    if (localDesktopSessionIsActive || !confirmTaskNavigation()) {
      return;
    }

    try {
      await logoutUser();
      clearAuthenticatedClientState();

      if (!authOptions.requiresAuthentication) {
        await loadWorkspace(null, null);
      }

      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  const handleRevokeAuthSession = async (sessionId: string) => {
    const session = authSessions.find((candidate) => candidate.id === sessionId);
    if (session?.sessionType === 'DesktopLocal' || session?.sessionType === 2) {
      return;
    }

    if (session?.isCurrent && !confirmTaskNavigation()) {
      return;
    }

    try {
      await revokeAuthSession(sessionId);
      const revokedCurrentSession = authSessions.some((session) =>
        session.id === sessionId && session.isCurrent);

      if (revokedCurrentSession) {
        await handleLogout();
        return;
      }

      setAuthSessions((currentSessions) =>
        currentSessions.filter((session) => session.id !== sessionId),
      );
      showToast(t('sessionRevoked'), 'info');
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleRequestAccountDeletion = async (
    confirmationEmail: string,
    currentPassword?: string,
  ) => {
    try {
      await requestAccountDeletion({ confirmationEmail, currentPassword: currentPassword || null });
      setAccountDeletion(await getAccountDeletion());
      showToast(t('accountDeletionRequested'), 'warning');
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  const handleCancelAccountDeletion = async () => {
    try {
      await cancelAccountDeletion();
      setAccountDeletion(null);
      showToast(t('accountDeletionCancelled'), 'info');
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  const handleUpdateAccountNotificationPreferences = async (
    requestBody: UpdateAccountNotificationPreferencesRequest,
  ) => {
    try {
      const updated = await updateAccountNotificationPreferences(requestBody);
      setAccountNotificationPreferences(updated);
      showToast(t('emailNotificationPreferencesSaved'));
      return updated;
    } catch (error) {
      showToast(getErrorMessage(error), 'error');
      throw error;
    }
  };

  const handleCreateProject = async (name: string, color?: string | null) => {
    try {
      const created = await createProject({
        name: name.trim(),
        color: color?.trim() || null,
      });
      setProjects((currentProjects) => [...currentProjects, created]);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleOpenTour = () => {
    if (!confirmTaskNavigation()) {
      return;
    }

    setMode('tour');
    setSelectedTaskId(null);
    setSelectedTaskWorkspaceId(null);
    setSelectedTask(null);
    setSettingsIsOpen(false);
    setAccountIsOpen(false);
    updateUrl('tour', null);
  };

  const handleCloseTour = () => {
    setMode('tasks');
    updateUrl('tasks', currentViewId);
  };

  const handleToggleSettings = () => {
    if (!workspaceAccessIsEnabled) {
      return;
    }

    setAccountIsOpen(false);
    setSettingsIsOpen((isOpen) => !isOpen);
  };

  const handleToggleAccount = () => {
    setSettingsIsOpen(false);
    setAccountIsOpen((isOpen) => !isOpen);
  };

  const handleCreateTaskItem = async (
    title: string,
    options: CreateTaskItemOptions = {},
  ) => {
    const targetWorkspaceId = options.workspaceId ?? workspace?.id ?? null;

    if (!targetWorkspaceId) {
      const message = t('createBoardBeforeTasks');
      showToast(message, 'error');
      return null;
    }

    try {
      const created = await createTaskItem({
        title,
        description: options.description,
        projectId: options.projectId ?? null,
        category: options.category ?? null,
      }, {
        workspaceId: targetWorkspaceId,
      });
      setMode('tasks');
      workspaceMutationSequenceRef.current += 1;
      if (targetWorkspaceId !== selectedWorkspaceId) {
        setSelectedTaskId(null);
        setSelectedTaskWorkspaceId(null);
        setSelectedTask(null);
        setSelectedWorkspaceId(targetWorkspaceId);
        setCurrentViewId(null);
        updateUrl('tasks', null);
        await loadWorkspace(null, targetWorkspaceId, { force: true });
      } else {
        setTaskItems((currentItems) => {
          const selectedWorkspaceIsAggregate = workspace
            ? isSystemAllTasksWorkspace(workspace)
            : false;

          if (!selectedWorkspaceIsAggregate && created.workspaceId !== selectedWorkspaceId) {
            return currentItems;
          }

          return [created, ...currentItems];
        });
      }
      if (currentViewId && targetWorkspaceId === selectedWorkspaceId) {
        setViewCounts((counts) => ({
          ...counts,
          [currentViewId]: (counts[currentViewId] ?? 0) + 1,
        }));
      }
      void performBackgroundCloudSync(targetWorkspaceId);
      return created;
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(message, 'error');
      return null;
    }
  };

  const handleListSubtasks = async (parentTaskItem: TaskItemDetailResponse) => {
    return listSubtasks(parentTaskItem.id, { workspaceId: parentTaskItem.workspaceId });
  };

  const handleCreateSubtask = async (
    parentTaskItem: TaskItemDetailResponse,
    requestBody: CreateTaskItemRequest,
  ) => {
    try {
      const created = await createSubtask(parentTaskItem.id, requestBody, {
        workspaceId: parentTaskItem.workspaceId,
      });
      workspaceMutationSequenceRef.current += 1;
      setTaskItems((currentItems) => currentItems.map((taskItem) =>
        taskItem.id === parentTaskItem.id
          ? {
              ...taskItem,
              subtaskCount: taskItem.subtaskCount + 1,
              subtaskPreviews: [created, ...(taskItem.subtaskPreviews ?? [])],
            }
          : taskItem));
      setSelectedTask((currentTask) => currentTask?.id === parentTaskItem.id
        ? {
            ...currentTask,
            subtaskCount: currentTask.subtaskCount + 1,
            subtaskPreviews: [created, ...(currentTask.subtaskPreviews ?? [])],
          }
        : currentTask);
      void performBackgroundCloudSync(parentTaskItem.workspaceId);
      return created;
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleDeleteSubtask = async (
    parentTaskItem: TaskItemSummaryResponse,
    subtaskId: string,
  ) => {
    try {
      if (cloudLinkedWorkspaceIds.includes(parentTaskItem.workspaceId)) {
        showToast(t('cleanupCloudLinkedUnavailable'), 'warning');
        return;
      }
      const updatedParent = await deleteSubtask(parentTaskItem.id, subtaskId, {
        workspaceId: parentTaskItem.workspaceId,
      });
      workspaceMutationSequenceRef.current += 1;
      setTaskItems((currentItems) => currentItems.map((taskItem) =>
        mergeTaskDetail(taskItem, updatedParent)));
      setSelectedTaskId(updatedParent.id);
      setSelectedTaskWorkspaceId(updatedParent.workspaceId);
      setSelectedTask(updatedParent);
      setSelectedTaskReturnTarget('wall');
      showToast(t('subtaskDeleted'));
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(message, 'error');
      throw error;
    }
  };
  const handleCopyTaskItemsToWorkspace = async (
    taskItemIds: string[],
    destinationWorkspaceId: string,
  ) => {
    if (taskItemIds.length === 0) {
      return;
    }

    try {
      await copyTaskItems({
        taskItemIds,
        destinationWorkspaceId,
      });

      if (destinationWorkspaceId === selectedWorkspaceId) {
        await loadWorkspace(currentViewId, selectedWorkspaceId, { force: true });
      }

      showToast(t('tasksCopied'));
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleSyncWorkspaceWithCloud = async (
    workspaceId: string,
    requestBody: SyncWorkspaceWithCloudRequest,
  ): Promise<SyncWorkspaceWithCloudResponse> => {
    const version = cloudSessionVersion.current;
    if (taskHasUnsavedChanges()) {
      showToast(t('syncSaveFirst'), 'warning');
      throw new Error(t('syncSaveFirst'));
    }
    if (cloudSyncInFlightRef.current.has(workspaceId)) {
      showToast(t('syncing'), 'info');
      throw new Error(t('syncing'));
    }
    cloudSyncInFlightRef.current.add(workspaceId);
    const mutation = workspaceMutationSequenceRef.current;
    try {
      const response = await syncWorkspaceWithCloud(workspaceId, requestBody);
      if (version !== cloudSessionVersion.current) throw new Error(t('cloudSyncPaused'));
      if (requestBody.previewTaskItemId) return response;
      setSyncRoots((currentRoots) => {
        const nextRoots = currentRoots.some((candidate) => candidate.id === response.root.id)
          ? currentRoots.map((candidate) =>
              candidate.id === response.root.id ? response.root : candidate)
          : [...currentRoots, response.root];
        syncRootsRef.current = nextRoots;
        return nextRoots;
      });
      await refreshAfterSync(workspaceId, response, version, mutation);
      if (version !== cloudSessionVersion.current) throw new Error(t('cloudSyncPaused'));
      const hasProblems = response.conflicts > 0 || response.failed > 0;
      showToast(
        hasProblems
          ? `${t('syncComplete')}: ${response.conflicts} ${t('syncConflicts')}, ${response.failed} ${t('syncFailedCount')}.`
          : t('syncComplete'),
        hasProblems ? 'warning' : 'info',
      );

      return response;
    } catch (error) {
      if (version === cloudSessionVersion.current) {
        await refreshAccessAfterSyncFailure(version);
        showToast(t('syncFailedHelp'), 'error');
      }
      throw error;
    } finally {
      cloudSyncInFlightRef.current.delete(workspaceId);
    }
  };

  const handleConnectCloudAccount = async (requestBody: ConnectCloudAccountRequest) => {
    try {
      const account = await connectCloudSyncAccount(requestBody);
      invalidateCloudImports();
      setCloudSyncAccount(account);
      // Connecting already reconciles the catalog in the desktop sidecar.
      await Promise.all([refreshDesktopMemberships(), loadWorkspace(currentViewId, selectedWorkspaceId, { force: true })]);
      showToast(t('cloudAccountConnected'), 'info');
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleDisconnectCloudAccount = async () => {
    try {
      await disconnectCloudSyncAccount();
      invalidateCloudImports();
      setCloudSyncAccount(null);
      await loadWorkspace(currentViewId, selectedWorkspaceId, { force: true });
      showToast(t('cloudAccountDisconnected'), 'info');
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleUpdateTaskItem = async (requestBody: UpdateTaskItemRequest) => {
    if (!selectedTask) {
      return;
    }

    try {
      const updated = await updateTaskItem(
        selectedTask.id,
        requestBody,
        { workspaceId: selectedTask.workspaceId },
      );
      applyTaskUpdate(updated);
      void performBackgroundCloudSync(updated.workspaceId);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleCreateTaskShareLink = async (
    taskItemId: string,
    requestBody: CreateTaskShareRequest,
  ) => {
    try {
      const targetTask = selectedTask?.id === taskItemId ? selectedTask : null;
      const requestOptions = { workspaceId: targetTask?.workspaceId ?? selectedTaskRequestWorkspaceId };
      const created = await createTaskShareLink(taskItemId, requestBody, requestOptions);
      const updated = await getTaskItem(taskItemId, requestOptions);
      setSelectedTask((currentTask) =>
        currentTask?.id === updated.id ? updated : currentTask,
      );
      setTaskItems((currentItems) =>
        currentItems.map((taskItem) =>
          taskItem.id === updated.id ? updated : taskItem,
        ),
      );
      await loadWorkspace(currentViewId);
      setErrorMessage(null);
      return created;
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleCreateTaskShareLinks = async (
    requestBody: CreateTaskShareLinkRequest,
  ) => {
    try {
      const created = await createTaskShareLinks(requestBody);
      await loadWorkspace(currentViewId);
      setErrorMessage(null);
      return created;
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleRevokeTaskShare = async (taskItemId: string, shareId: string) => {
    try {
      const targetTask = selectedTask?.id === taskItemId ? selectedTask : null;
      const updated = await revokeTaskShare(
        taskItemId,
        shareId,
        { workspaceId: targetTask?.workspaceId ?? selectedTaskRequestWorkspaceId },
      );
      setSelectedTask((currentTask) =>
        currentTask?.id === updated.id ? updated : currentTask,
      );
      setTaskItems((currentItems) =>
        currentItems.map((taskItem) =>
          taskItem.id === updated.id ? updated : taskItem,
        ),
      );
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleUpdateTaskShareRole = async (
    taskItemId: string,
    shareId: string,
    requestBody: UpdateTaskShareRequest,
  ) => {
    try {
      const targetTask = selectedTask?.id === taskItemId ? selectedTask : null;
      const updated = await updateTaskShareRole(
        taskItemId,
        shareId,
        requestBody,
        { workspaceId: targetTask?.workspaceId ?? selectedTaskRequestWorkspaceId },
      );
      setSelectedTask((currentTask) =>
        currentTask?.id === updated.id ? updated : currentTask,
      );
      setTaskItems((currentItems) =>
        currentItems.map((taskItem) =>
          taskItem.id === updated.id ? updated : taskItem,
        ),
      );
      setErrorMessage(null);
      return updated;
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleUpdateTaskItems = async (
    taskItemIds: string[],
    requestBody: UpdateTaskItemRequest,
  ) => {
    if (taskItemIds.length === 0) {
      return;
    }

    try {
      await Promise.all(taskItemIds.map((taskItemId) => {
        const taskItem = taskItems.find((currentTask) => currentTask.id === taskItemId);
        return updateTaskItem(taskItemId, requestBody, { workspaceId: taskItem?.workspaceId });
      }));
      await loadWorkspace(currentViewId);
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  };

  const { addNote, updateNote, deleteNote } = useTaskNotes(
    selectedTask, applyTaskUpdate, performBackgroundCloudSync, showToast,
  );

  const handleArchiveTaskItem = async () => {
    if (!selectedTask || !confirmTaskNavigation()) {
      return;
    }

    try {
      const archived = await archiveTaskItem(
        selectedTask.id,
        { workspaceId: selectedTask.workspaceId },
      );
      const archiveViewId = findViewId(savedViews, 'Archive') ?? currentViewId;
      setCurrentViewId(archiveViewId);
      setSelectedTaskId(archived.id);
      setSelectedTaskWorkspaceId(archived.workspaceId);
      setSelectedTask(archived);
      updateUrl('tasks', archiveViewId);
      await loadWorkspace(archiveViewId);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  };

  const handleArchiveTaskItems = async (taskItemIds: string[]) => {
    if (taskItemIds.length === 0) {
      return;
    }

    try {
      await Promise.all(
        taskItemIds.map((taskItemId) => {
          const taskItem = taskItems.find((currentTask) => currentTask.id === taskItemId);
          return archiveTaskItem(taskItemId, { workspaceId: taskItem?.workspaceId });
        }),
      );
      setSelectedTaskId(null);
      setSelectedTaskWorkspaceId(null);
      setSelectedTask(null);
      await loadWorkspace(currentViewId);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      const deletedProject = projects.find((project) => project.id === projectId) ?? null;
      const remainingProjects = projects.filter((project) => project.id !== projectId);
      await deleteProject(projectId);
      setProjects(remainingProjects);
      setTaskItems((currentItems) =>
        currentItems.map((taskItem) => {
          const nextCategory = deletedProject
            ? joinTaskCategories(
              splitTaskCategories(taskItem.category).filter((category) =>
                category.toLowerCase() !== deletedProject.name.toLowerCase()),
            )
            : taskItem.category;
          const nextProjectId = taskItem.projectId === projectId
            ? getPrimaryProjectIdForCategories(nextCategory, remainingProjects)
            : taskItem.projectId;

          return {
            ...taskItem,
            projectId: nextProjectId,
            category: nextCategory,
          };
        }),
      );
      await loadWorkspace(currentViewId, selectedWorkspaceId, { force: true });
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleReopenTaskItem = async (note?: string) => {
    if (!selectedTask || !confirmTaskNavigation()) {
      return;
    }

    try {
      const reopened = await reopenTaskItem(
        selectedTask.id,
        { note },
        { workspaceId: selectedTask.workspaceId },
      );
      const activeViewId = findViewId(savedViews, 'All Tasks') ??
        findViewId(savedViews, 'Overview') ??
        currentViewId;
      setCurrentViewId(activeViewId);
      setSelectedTaskId(reopened.id);
      setSelectedTaskWorkspaceId(reopened.workspaceId);
      setSelectedTask(reopened);
      updateUrl('tasks', activeViewId);
      await loadWorkspace(activeViewId);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  };

  const handleReopenTaskItems = async (taskItemIds: string[], note?: string) => {
    if (taskItemIds.length === 0) {
      return;
    }

    try {
      await reopenTaskItems({
        taskItemIds,
        note: note?.trim() || null,
      });
      setSelectedTaskId(null);
      setSelectedTaskWorkspaceId(null);
      setSelectedTask(null);
      await loadWorkspace(currentViewId, selectedWorkspaceId, { force: true });
      showToast(t('tasksUnarchived'));
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleDeleteTaskItemsPermanently = async (taskItemIds: string[]) => {
    if (taskItemIds.length === 0) {
      return;
    }

    try {
      const taskIdsByWorkspace = taskItemIds.reduce((groups, taskItemId) => {
        const taskWorkspaceId = taskItems.find((taskItem) => taskItem.id === taskItemId)?.workspaceId;
        if (!taskWorkspaceId) {
          return groups;
        }

        const workspaceTaskIds = groups.get(taskWorkspaceId) ?? [];
        workspaceTaskIds.push(taskItemId);
        groups.set(taskWorkspaceId, workspaceTaskIds);
        return groups;
      }, new Map<string, string[]>());

      if (taskIdsByWorkspace.size === 0) {
        throw new Error(t('selectedTasksUnavailable'));
      }

      if (cloudLinkedWorkspaceIds.some((id) => taskIdsByWorkspace.has(id))) {
        showToast(t('cleanupCloudLinkedUnavailable'), 'warning');
        return;
      }
      await Promise.all([...taskIdsByWorkspace.entries()].map(([workspaceId, workspaceTaskIds]) =>
        deleteTaskItemsPermanently(
          { taskItemIds: workspaceTaskIds },
          { workspaceId },
        )));
      setSelectedTaskId(null);
      setSelectedTaskWorkspaceId(null);
      setSelectedTask(null);
      setSelectedTaskReturnTarget('wall');
      await loadWorkspace(currentViewId, selectedWorkspaceId, { force: true });
      showToast(t('tasksDeletedPermanently'));
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleDeleteOldArchivedTasks = async (
    workspaceId: string,
    olderThanDays: number,
    status: string | null = null,
  ) => {
    try {
      const archivedTasks = await listTaskItems(
        { archive: 'Archived' },
        { workspaceId },
      );
      const cutoff = Date.now() - Math.max(0, olderThanDays) * 24 * 60 * 60 * 1000;
      const taskItemIds = archivedTasks
        .filter((taskItem) =>
          taskItem.archivedAt &&
          new Date(taskItem.archivedAt).getTime() <= cutoff &&
          (!status ||
            taskItem.status?.localeCompare(status, undefined, {
              sensitivity: 'accent',
            }) === 0))
        .map((taskItem) => taskItem.id);

      if (taskItemIds.length === 0) {
        showToast(t('noArchivedTasksToDelete'), 'info');
        return 0;
      }

      await deleteTaskItemsPermanently(
        { taskItemIds },
        { workspaceId },
      );

      if (selectedWorkspaceId === workspaceId) {
        await loadWorkspace(currentViewId, workspaceId, { force: true });
      }

      showToast(t('tasksDeletedPermanently'));
      return taskItemIds.length;
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleSaveStatusOptions = (statuses: StatusOption[]) => {
    const normalizedStatuses = statuses
      .map((status) => ({ name: status.name.trim(), color: status.color }))
      .filter((status, index, values) => status.name &&
        values.findIndex((candidate) => candidate.name.toLowerCase() === status.name.toLowerCase()) === index)
      .sort((first, second) => first.name.localeCompare(second.name));
    setConfiguredStatuses(normalizedStatuses);
    window.localStorage.setItem(statusOptionsStorageKey, JSON.stringify(normalizedStatuses));
  };

  const handleUpdateWorkspace = async (requestBody: UpdateWorkspaceRequest) => {
    try {
      const updated = await updateWorkspace(requestBody);
      setWorkspace(updated);
      setWorkspaces((currentWorkspaces) =>
        currentWorkspaces.map((currentWorkspace) =>
          currentWorkspace.id === updated.id ? updated : currentWorkspace,
        ),
      );
      void performBackgroundCloudSync(updated.id);
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleUpdateWorkspaceById = async (
    workspaceId: string,
    requestBody: UpdateWorkspaceRequest,
  ) => {
    try {
      const updated = await updateWorkspaceById(workspaceId, requestBody);
      setWorkspaces((currentWorkspaces) =>
        currentWorkspaces.map((currentWorkspace) =>
          currentWorkspace.id === updated.id ? updated : currentWorkspace,
        ),
      );
      setWorkspace((currentWorkspace) =>
        currentWorkspace?.id === updated.id ? updated : currentWorkspace,
      );
      void performBackgroundCloudSync(updated.id);
      await loadAuth();
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  const handleDeleteWorkspace = async (workspaceId: string) => {
    if (selectedTask?.workspaceId === workspaceId && !confirmTaskNavigation()) {
      return;
    }

    try {
      const workspaceToDelete = workspaces.find((currentWorkspace) => currentWorkspace.id === workspaceId);

      if (workspaceToDelete && isSystemAllTasksWorkspace(workspaceToDelete)) {
        showToast(t('systemBoardCannotBeDeleted'), 'warning');
        return;
      }

      if (cloudLinkedWorkspaceIds.includes(workspaceId)) {
        showToast(t('cleanupCloudLinkedUnavailable'), 'warning');
        return;
      }
      await deleteWorkspace(workspaceId);
      setWorkspaces((currentWorkspaces) =>
        currentWorkspaces.filter((currentWorkspace) => currentWorkspace.id !== workspaceId),
      );
      if (selectedWorkspaceId === workspaceId) {
        setSelectedWorkspaceId(null);
        setSelectedTaskId(null);
        setSelectedTaskWorkspaceId(null);
        setSelectedTask(null);
      }
      await loadAuth();
      await loadWorkspace(null, null, { force: true });
      showToast(t('workspaceDeleted'), 'info');
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  const handleUpdateProject = async (id: string, requestBody: UpdateProjectRequest) => {
    try {
      const updated = await updateProject(id, requestBody);
      setProjects((currentProjects) =>
        currentProjects.map((project) =>
          project.id === updated.id ? updated : project,
        ),
      );
      setErrorMessage(null);
    } catch (error) {
      const message = getErrorMessage(error);
      setErrorMessage(message);
      showToast(message, 'error');
      throw error;
    }
  };

  if (resetPasswordToken || (mode !== 'tour' &&
    (isLoadingAuth || (authOptions.requiresAuthentication && !currentUser)))) {
    return (
      <AuthLayout
        language={language}
        onChangeLanguage={setLanguage}
        onOpenTour={resetPasswordToken ? undefined : handleOpenTour}
        t={t}
      >
        {isLoadingAuth && !resetPasswordToken ? (
          <p role="status">{t('loadingAccount')}</p>
        ) : (
          <AuthPanel
            authOptions={authOptions}
            currentUser={null}
            isLoading={isLoadingAuth}
            onDevelopmentLogin={handleDevelopmentLogin}
            onForgotPassword={handleForgotPassword}
            onGuestLogin={handleGuestLogin}
            onLogin={handleLogin}
            onRegister={handleRegister}
            onResetPassword={handleResetPassword}
            onResetPasswordComplete={handleResetPasswordComplete}
            resetPasswordToken={resetPasswordToken}
            localDesktopSessionIsActive={false}
            temporarySessionIsActive={false}
            t={t}
            variant="gate"
          />
        )}
        <ToastStack onDismiss={dismissToast} toasts={toasts} />
      </AuthLayout>
    );
  }

  const mobileSidebarIsOpen = !sidebarIsCollapsed &&
    window.matchMedia(drawerQuery).matches;

  return (
    <main
      className="app-shell"
      data-mobile-sidebar-open={mobileSidebarIsOpen}
      data-sidebar-collapsed={sidebarIsCollapsed}
      style={{ '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}
    >
      <Sidebar
        accountNotificationCount={accountNotificationCount}
        counts={viewCounts}
        currentUser={currentUser}
        currentViewId={currentViewId}
        language={language}
        mode={mode}
        onCreateWorkspace={handleCreateWorkspace}
        onDeleteWorkspace={handleDeleteWorkspace}
        onLeaveWorkspaceAccess={handleLeaveWorkspaceAccess}
        onOpenAccount={handleToggleAccount}
        onOpenSettings={handleToggleSettings}
        onOpenTour={handleOpenTour}
        onRefresh={() => void loadWorkspace(currentViewId, selectedWorkspaceId, { force: true })}
        onResizeStart={handleStartSidebarResize}
        onSelectWorkspace={handleSelectWorkspace}
        onSelectView={handleSelectSavedView}
        onToggleSidebar={() => setSidebarIsCollapsed((isCollapsed) => !isCollapsed)}
        onUpdateWorkspace={handleUpdateWorkspaceById}
        connectionStatus={connectionStatus}
        lastPingedAt={lastPingedAt}
        savedViews={savedViews}
        sidebarIsCollapsed={sidebarIsCollapsed}
        syncRoots={syncRoots}
        workspaceAccessIsEnabled={workspaceAccessIsEnabled}
        localDesktopSessionIsActive={localDesktopSessionIsActive}
        temporarySessionIsActive={temporarySessionIsActive}
        t={t}
        workspace={workspace}
        workspaces={workspaces}
      />

      <section
        aria-hidden={mobileSidebarIsOpen ? true : undefined}
        aria-label="Task workspace"
        className="workspace"
      >
        {mode === 'tour' ? (
          <ProductTourPage onClose={handleCloseTour} t={t} />
        ) : (
          <TaskBoard
            cloudSyncAccount={cloudSyncAccount}
            currentView={currentView}
            currentUserEmail={currentUser?.user.email ?? null}
            colorOptions={taskColorOptions}
            isLoading={isLoadingWorkspace}
            isLoadingDetail={isLoadingDetail}
            isRefreshing={isRefreshingWorkspace}
            onAddTimelineEntry={addNote}
            onArchive={handleArchiveTaskItem}
            onArchiveTaskItems={handleArchiveTaskItems}
            onBeforeTaskNavigation={confirmTaskNavigation}
            onCopyTaskItemsToWorkspace={handleCopyTaskItemsToWorkspace}
            onCreateTaskItem={handleCreateTaskItem}
            onCreateSubtask={handleCreateSubtask}
            onListDraftProjects={listProjects}
            onListSubtasks={handleListSubtasks}
            onCreateProject={handleCreateProject}
            onCreateTaskShareLink={handleCreateTaskShareLink}
            onCreateTaskShareLinks={handleCreateTaskShareLinks}
            onCreateWorkspaceInvitation={handleCreateWorkspaceInvitation}
            onDeleteTimelineEntry={deleteNote}
            onDeleteProject={handleDeleteProject}
            onDeleteSubtask={handleDeleteSubtask}
            onReopen={handleReopenTaskItem}
            onReopenTaskItems={handleReopenTaskItems}
            onDeleteTaskItemsPermanently={handleDeleteTaskItemsPermanently}
            onRevokeTaskShare={handleRevokeTaskShare}
            onRevokeWorkspaceInvitation={handleRevokeWorkspaceInvitation}
            onRemoveWorkspaceMember={handleRemoveWorkspaceMember}
            onSelectTaskItem={(id, workspaceId, returnTarget = 'wall') => {

              setSelectedTaskId(id);
              setSelectedTaskWorkspaceId(workspaceId);
              setSelectedTaskReturnTarget(returnTarget);
            }}
            onCloseTaskItem={(destination = 'default') => {
              if (destination === 'board' && selectedTask && selectedTask.workspaceId !== selectedWorkspaceId) {
                openWorkspace(selectedTask.workspaceId);
                return;
              }
              if (
                (destination === 'parent' || (
                  destination === 'default' &&
                  selectedTaskReturnTarget === 'parent'
                )) &&
                selectedTask?.parentTaskItemId
              ) {
                setSelectedTaskId(selectedTask.parentTaskItemId);
                setSelectedTaskWorkspaceId(selectedTask.workspaceId);
                setSelectedTaskReturnTarget('wall');
                return;
              }

              setSelectedTaskId(null);
              setSelectedTaskWorkspaceId(null);
              setSelectedTask(null);
              setSelectedTaskReturnTarget('wall');
            }}
            onUpdateTaskShareRole={handleUpdateTaskShareRole}
            onUpdateTaskItems={handleUpdateTaskItems}
            onUpdateTaskItem={handleUpdateTaskItem}
            onUpdateTimelineEntry={updateNote}
            onUnsavedChangesChange={setTaskHasUnsavedChanges}
            onUpdateProject={handleUpdateProject}
            onSyncWorkspaceWithCloud={handleSyncWorkspaceWithCloud}
            onUpdateWorkspace={handleUpdateWorkspace}
            onUpdateWorkspaceMemberRole={handleUpdateWorkspaceMemberRole}
            onShowToast={showToast}
            projects={projects}
            localDesktopSessionIsActive={localDesktopSessionIsActive}
            selectedTask={selectedTask}
            selectedTaskId={selectedTaskId}
            statusOptions={statusOptions}
            statusColors={statusColors}
            syncRoot={syncRoots.find((root) => root.localWorkspaceId === workspace?.id) ?? null}
            taskItems={taskItems}
            t={t}
            workspaceInvitations={workspaceInvitations}
            workspaceMembers={workspaceMembers}
            workspace={workspace}
            workspaces={workspaces}
          />
        )}
      </section>

      {settingsIsOpen && workspaceAccessIsEnabled ? (
        <SettingsPanel
          cleanupCloudLinkedWorkspaceIds={cloudLinkedWorkspaceIds}
          cleanupPreferredWorkspaceId={workspace?.id ?? null}
          cleanupWorkspaces={cleanupWorkspaces}
          configuredStatuses={configuredStatuses}
          language={language}
          onChangeLanguage={setLanguage}
          onDeleteOldArchivedTasks={handleDeleteOldArchivedTasks}
          onDeleteWorkspace={handleDeleteWorkspace}
          onSaveStatusOptions={handleSaveStatusOptions}
          onClose={() => setSettingsIsOpen(false)}
          t={t}
        />
      ) : null}
      {accountIsOpen ? (
        <AccountPanel
          accountDeletion={accountDeletion}
          accountNotificationPreferences={accountNotificationPreferences}
          authSessions={authSessions}
          authOptions={authOptions}
          cloudSyncAccount={cloudSyncAccount}
          currentUser={currentUser}
          incomingTaskShares={incomingTaskShares}
          incomingWorkspaceInvitations={incomingWorkspaceInvitations}
          isLoadingAuth={isLoadingAuth}
          onAcceptIncomingWorkspaceInvitation={handleAcceptIncomingWorkspaceInvitation}
          onCancelAccountDeletion={handleCancelAccountDeletion}
          onClose={() => setAccountIsOpen(false)}
          onDeclineIncomingWorkspaceInvitation={handleDeclineIncomingWorkspaceInvitation}
          onConnectCloudAccount={handleConnectCloudAccount}
          onDisconnectCloudAccount={handleDisconnectCloudAccount}
          onDevelopmentLogin={handleDevelopmentLogin}
          onForgotPassword={handleForgotPassword}
          onGuestLogin={handleGuestLogin}
          onLeaveTaskShare={handleLeaveTaskShare}
          onLogin={handleLogin}
          onLogout={handleLogout}
          onOpenTour={handleOpenTour}
          onUpdateAccountNotificationPreferences={handleUpdateAccountNotificationPreferences}
          onRequestAccountDeletion={handleRequestAccountDeletion}
          onRegister={handleRegister}
          onRevokeAuthSession={handleRevokeAuthSession}
          onResetPassword={handleResetPassword}
          onResetPasswordComplete={handleResetPasswordComplete}
          resetPasswordToken={resetPasswordToken}
          localDesktopSessionIsActive={localDesktopSessionIsActive}
          temporarySessionIsActive={temporarySessionIsActive}
          t={t}
        />
      ) : null}
      {mode === 'tour' ? null : (
        <ToastStack onDismiss={dismissToast} toasts={toasts} />
      )}
    </main>
  );
}



export default App;
