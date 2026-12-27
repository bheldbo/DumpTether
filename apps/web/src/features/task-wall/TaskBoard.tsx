import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Icon } from '../../components/Icon';
import { TaskFilterBar } from '../../components/TaskFilterBar';
import { usePackedWall } from './usePackedWall';
import { TaskSyncIndicator } from '../../components/TaskSyncIndicator';
import { type ToastTone } from '../../appTypes';
import {
  formatFullDate,
  formatRelativeDate,
  formatWorkspaceName,
  isOwnerRole,
  isReadOnlyRole,
  isSystemAllTasksWorkspace,
  isTaskShareWorkspace,
  isTextEditingTarget,
} from '../../appUtils';
import { type Translate } from '../../localization';
import {
  applyTaskWallFilters,
  buildTaskFilterOptions,
  emptyTaskWallFilters,
  getContextChipStyle,
  getFollowUpTone,
  boardAccent,
  getTaskCardStyle,
  getTaskState,
  splitTaskCategories,
  taskWallFiltersAreActive,
  type TaskWallFilters,
  uniqueSorted,
} from '../../taskUtils';
import type {
  CloudSyncAccountResponse,
  CreateTaskShareLinkRequest,
  CreateTaskShareRequest,
  CreateTaskItemRequest,
  CreateWorkspaceInvitationRequest,
  ProjectResponse,
  SavedViewResponse,
  SavedViewSort,
  TaskItemDetailResponse,
  TaskItemShareRole,
  TaskItemSummaryResponse,
  TaskShareLinkResponse,
  SyncRootResponse,
  SyncWorkspaceWithCloudRequest,
  SyncWorkspaceWithCloudResponse,
  WorkspaceInvitationResponse,
  WorkspaceMemberResponse,
  UpdateProjectRequest,
  UpdateTaskItemRequest,
  UpdateTaskShareRequest,
  UpdateWorkspaceMemberRequest,
  UpdateWorkspaceRequest,
  WorkspaceResponse,
} from '../../types';
import { type CreateTaskItemOptions } from './taskWallTypes';
import { PermanentDeleteDialog, ReopenDialog } from '../task-detail/TaskDialogs';
import { ChecklistProgress } from '../../components/ChecklistProgress';
import { SubtaskPreviews } from './SubtaskPreviews';
import './TaskCards.css';
import type { NoteActions } from '../timeline/useTaskNotes';
import { TaskDetail } from '../task-detail/TaskDetail';
import { ShareDialog } from '../sharing/ShareDialog';
import { BoardLoadingState } from './BoardLoadingState';
import { DraftTaskCard } from './DraftTaskCard';
import { FloatingBoardActions } from './FloatingBoardActions';
import { WorkspaceHeader } from './WorkspaceHeader';
import { CloudSyncDialog } from '../sync/CloudSyncDialog';

interface DraftTaskTarget {
  workspaceId: string;
  workspaceName: string;
  workspaceColor: string | null;
  projects: ProjectResponse[];
  selectedProjectId: string;
}
export function TaskBoard({
  colorOptions,
  currentView,
  currentUserEmail,
  cloudSyncAccount,
  isLoading,
  isLoadingDetail,
  isRefreshing,
  localDesktopSessionIsActive,
  onAddTimelineEntry,
  onArchive,
  onArchiveTaskItems,
  onBeforeTaskNavigation,
  onCopyTaskItemsToWorkspace,
  onCreateProject,
  onCreateTaskShareLink,
  onCreateTaskShareLinks,
  onCreateTaskItem,
  onCreateSubtask,
  onCreateWorkspaceInvitation,
  onDeleteProject,
  onDeleteSubtask,
  onDeleteTimelineEntry,
  onListDraftProjects,
  onListSubtasks,
  onReopen,
  onReopenTaskItems,
  onDeleteTaskItemsPermanently,
  onRemoveWorkspaceMember,
  onRevokeTaskShare,
  onRevokeWorkspaceInvitation,
  onCloseTaskItem,
  onSelectTaskItem,
  onUnsavedChangesChange,
  onUpdateProject,
  onSyncWorkspaceWithCloud,
  onUpdateTaskShareRole,
  onUpdateTaskItems,
  onUpdateTaskItem,
  onUpdateTimelineEntry,
  onUpdateWorkspace,
  onUpdateWorkspaceMemberRole,
  onShowToast,
  projects,
  selectedTask,
  selectedTaskId,
  statusOptions,
  statusColors,
  syncRoot,
  taskItems,
  t,
  workspaceInvitations,
  workspaceMembers,
  workspace,
  workspaces,
}: {
  colorOptions: string[];
  currentView: SavedViewResponse | null;
  currentUserEmail: string | null;
  cloudSyncAccount: CloudSyncAccountResponse | null;
  isLoading: boolean;
  isLoadingDetail: boolean;
  isRefreshing: boolean;
  localDesktopSessionIsActive: boolean;
  onAddTimelineEntry: NoteActions['onAddTimelineEntry'];
  onArchive: () => Promise<void>;
  onArchiveTaskItems: (taskItemIds: string[]) => Promise<void>;
  onBeforeTaskNavigation: () => boolean;
  onCopyTaskItemsToWorkspace: (taskItemIds: string[], workspaceId: string) => Promise<void>;
  onCreateProject: (name: string, color?: string | null) => Promise<void>;
  onCreateTaskShareLink: (
    taskItemId: string,
    requestBody: CreateTaskShareRequest,
  ) => Promise<TaskShareLinkResponse>;
  onCreateTaskShareLinks: (
    requestBody: CreateTaskShareLinkRequest,
  ) => Promise<TaskShareLinkResponse>;
  onCreateTaskItem: (
    title: string,
    options?: CreateTaskItemOptions,
  ) => Promise<TaskItemDetailResponse | null>;
  onCreateSubtask: (
    parentTaskItem: TaskItemDetailResponse,
    requestBody: CreateTaskItemRequest,
  ) => Promise<TaskItemDetailResponse>;
  onListDraftProjects: (options: { workspaceId: string; signal: AbortSignal }) => Promise<ProjectResponse[]>;
  onListSubtasks: (
    parentTaskItem: TaskItemDetailResponse,
  ) => Promise<TaskItemSummaryResponse[]>;
  onCreateWorkspaceInvitation: (
    requestBody: CreateWorkspaceInvitationRequest,
  ) => Promise<WorkspaceInvitationResponse>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onDeleteSubtask: (parentTaskItem: TaskItemSummaryResponse, subtaskId: string) => Promise<void>;
  onDeleteTimelineEntry: (entryId: string) => Promise<void>;
  onReopen: (note?: string) => Promise<void>;
  onReopenTaskItems: (taskItemIds: string[], note?: string) => Promise<void>;
  onDeleteTaskItemsPermanently: (taskItemIds: string[]) => Promise<void>;
  onRemoveWorkspaceMember: (userId: string) => Promise<void>;
  onRevokeTaskShare: (taskItemId: string, shareId: string) => Promise<void>;
  onRevokeWorkspaceInvitation: (id: string) => Promise<void>;
  onCloseTaskItem: (destination?: 'default' | 'board' | 'parent') => void;
  onSelectTaskItem: (
    id: string,
    workspaceId: string,
    returnTarget?: 'wall' | 'parent',
  ) => void;
  onUnsavedChangesChange: (hasUnsavedChanges: boolean) => void;
  onUpdateProject: (id: string, requestBody: UpdateProjectRequest) => Promise<void>;
  onSyncWorkspaceWithCloud: (
    workspaceId: string,
    requestBody: SyncWorkspaceWithCloudRequest,
  ) => Promise<SyncWorkspaceWithCloudResponse>;
  onUpdateTaskShareRole: (
    taskItemId: string,
    shareId: string,
    requestBody: UpdateTaskShareRequest,
  ) => Promise<TaskItemDetailResponse>;
  onUpdateTaskItems: (taskItemIds: string[], requestBody: UpdateTaskItemRequest) => Promise<void>;
  onUpdateTaskItem: (requestBody: UpdateTaskItemRequest) => Promise<void>;
  onUpdateTimelineEntry: NoteActions['onUpdateTimelineEntry'];
  onUpdateWorkspace: (requestBody: UpdateWorkspaceRequest) => Promise<void>;
  onUpdateWorkspaceMemberRole: (
    userId: string,
    requestBody: UpdateWorkspaceMemberRequest,
  ) => Promise<WorkspaceMemberResponse>;
  onShowToast: (message: string, tone?: ToastTone) => void;
  projects: ProjectResponse[];
  selectedTask: TaskItemDetailResponse | null;
  selectedTaskId: string | null;
  statusOptions: string[];
  statusColors: Record<string, string>;
  syncRoot: SyncRootResponse | null;
  taskItems: TaskItemSummaryResponse[];
  t: Translate;
  workspaceInvitations: WorkspaceInvitationResponse[];
  workspaceMembers: WorkspaceMemberResponse[];
  workspace: WorkspaceResponse | null;
  workspaces: WorkspaceResponse[];
}) {
  const currentWorkspaceMember = currentUserEmail
    ? workspaceMembers.find((member) =>
        member.email.toLowerCase() === currentUserEmail.toLowerCase())
    : null;
  const workspaceIsCloudImported = syncRoot?.origin === 'CloudImported' ||
    syncRoot?.origin === 2;
  const effectiveWorkspaceRole = workspaceIsCloudImported
    ? syncRoot?.remoteRole
    : currentWorkspaceMember?.role;
  const currentUserOwnsWorkspace = effectiveWorkspaceRole
    ? isOwnerRole(effectiveWorkspaceRole)
    : !currentUserEmail;
  const workspaceIsTaskShareOnly =
    isTaskShareWorkspace(workspace ?? { accessKind: 'Membership' }) ||
    syncRoot?.remoteAccessKind === 'TaskShare';
  const currentUserHasReadOnlyWorkspaceAccess =
    Boolean(effectiveWorkspaceRole && isReadOnlyRole(effectiveWorkspaceRole));
  const hasWorkspace = Boolean(workspace?.id);
  const workspaceIsSystemAllTasks = workspace ? isSystemAllTasksWorkspace(workspace) : false;
  const creatableWorkspaces = useMemo(
    () => workspaces.filter((candidate) =>
      !isSystemAllTasksWorkspace(candidate) &&
      !isTaskShareWorkspace(candidate) &&
      (!candidate.role || !isReadOnlyRole(candidate.role))),
    [workspaces],
  );
  const canManageSharing = !workspaceIsCloudImported &&
    currentUserOwnsWorkspace &&
    !workspaceIsTaskShareOnly &&
    !workspaceIsSystemAllTasks;
  const canManageWorkspaceMetadata = currentUserOwnsWorkspace &&
    !workspaceIsTaskShareOnly &&
    !workspaceIsSystemAllTasks;
  const archiveViewIsActive = currentView?.filter.archive === 'Archived';
  const canCreateTask = hasWorkspace &&
    !archiveViewIsActive &&
    !workspaceIsTaskShareOnly &&
    !currentUserHasReadOnlyWorkspaceAccess;
  const canUseBatchActions = hasWorkspace &&
    !workspaceIsTaskShareOnly &&
    !currentUserHasReadOnlyWorkspaceAccess;
  const [filters, setFilters] = useState<TaskWallFilters>(emptyTaskWallFilters);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(() => new Set());
  const [pendingDeletedNoteIds, setPendingDeletedNoteIds] = useState<string[]>([]);
  const [editModeIsEnabled, setEditModeIsEnabled] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [batchReopenIsOpen, setBatchReopenIsOpen] = useState(false);
  const [batchPermanentDeleteIsOpen, setBatchPermanentDeleteIsOpen] = useState(false);
  const [batchShareIsOpen, setBatchShareIsOpen] = useState(false);
  const [cloudSyncIsOpen, setCloudSyncIsOpen] = useState(false);
  const [cloudSyncWorkspaceId, setCloudSyncWorkspaceId] = useState<string | null>(null);
  const [wallSort, setWallSort] = useState<SavedViewSort>(() => ({
    field: currentView?.sort.field ?? 'lastTouchedAt',
    direction: currentView?.sort.direction ?? 'desc',
  }));
  const longPressTimerRef = useRef<number | null>(null);
  const longPressHandledRef = useRef(false);
  const visibleTaskItems = useMemo(
    () => sortTaskItems(
      applyTaskWallFilters(taskItems, filters, currentUserEmail, projects),
      wallSort,
    ),
    [currentUserEmail, filters, projects, taskItems, wallSort],
  );
  const [draftTaskIsOpen, setDraftTaskIsOpen] = useState(false);
  const focusedTaskItem = selectedTaskId
    ? selectedTask?.parentTaskItemId
      ? visibleTaskItems.find((taskItem) => taskItem.id === selectedTask.parentTaskItemId) ?? selectedTask
      : visibleTaskItems.find((taskItem) => taskItem.id === selectedTaskId) ??
        (selectedTask?.id === selectedTaskId ? selectedTask : null)
    : null;
  const focusModeIsEnabled = Boolean(selectedTaskId);
  const wallRef = usePackedWall(!focusModeIsEnabled, visibleTaskItems);
  const displayedTaskItems = selectedTaskId
    ? focusedTaskItem ? [focusedTaskItem] : []
    : visibleTaskItems;
  const focusedTaskWorkspace = selectedTask
    ? workspaces.find((candidate) => candidate.id === selectedTask.workspaceId) ?? null
    : null;
  const parentTask = selectedTask?.parentTaskItemId
    ? taskItems.find((candidate) => candidate.id === selectedTask.parentTaskItemId)
    : null;
  const archivedAt = selectedTask?.archivedAt ?? selectedTask?.parentArchivedAt ?? parentTask?.archivedAt;
  const canCreateSubtasks = Boolean(
    focusedTaskWorkspace &&
    !isTaskShareWorkspace(focusedTaskWorkspace) &&
    (!focusedTaskWorkspace.role || !isReadOnlyRole(focusedTaskWorkspace.role)),
  );
  const projectByName = useMemo(
    () => new Map(projects.map((project) => [project.name.toLowerCase(), project])),
    [projects],
  );
  const filterOptions = useMemo(
    () => buildTaskFilterOptions(taskItems, colorOptions),
    [colorOptions, taskItems],
  );
  useEffect(() => {
    setFilters((currentFilters) => {
      if (!currentFilters.sharedWith) {
        return currentFilters;
      }

      const selectedEmail = currentFilters.sharedWith.trim().toLowerCase();
      return filterOptions.sharedWith.some((email) => email.toLowerCase() === selectedEmail)
        ? currentFilters
        : { ...currentFilters, sharedWith: '' };
    });
  }, [filterOptions.sharedWith]);
  const filtersAreActive = taskWallFiltersAreActive(filters);
  const selectedProjectIds = filters.projectIds;
  const [draftTaskTarget, setDraftTaskTarget] = useState<DraftTaskTarget | null>(null);
  const toggleProjectFilter = useCallback((projectId: string) => {
    setFilters((currentFilters) => {
      if (!projectId) {
        return {
          ...currentFilters,
          category: '',
          projectIds: [],
        };
      }

      const nextProjectIds = currentFilters.projectIds.includes(projectId)
        ? currentFilters.projectIds.filter((currentProjectId) => currentProjectId !== projectId)
        : [...currentFilters.projectIds, projectId];

      return {
        ...currentFilters,
        category: '',
        projectIds: nextProjectIds,
      };
    });
  }, []);
  useEffect(() => {
    setPendingDeletedNoteIds([]);
  }, [selectedTaskId, archivedAt]);

  useEffect(() => {
    setWallSort({
      field: currentView?.sort.field ?? 'lastTouchedAt',
      direction: currentView?.sort.direction ?? 'desc',
    });
  }, [currentView?.id, currentView?.sort.direction, currentView?.sort.field]);

  useEffect(() => {
    setSelectedTaskIds((currentIds) =>
      currentIds.filter((id) => visibleTaskItems.some((taskItem) => taskItem.id === id)),
    );
  }, [visibleTaskItems]);

  const toggleSelectedTask = useCallback((taskItemId: string) => {
    setSelectedTaskIds((currentIds) =>
      currentIds.includes(taskItemId)
        ? currentIds.filter((currentId) => currentId !== taskItemId)
        : [...currentIds, taskItemId],
    );
  }, []);

  const closeEditMode = useCallback(() => {
    setEditModeIsEnabled(false);
    setSelectedTaskIds([]);
    setBatchReopenIsOpen(false);
    setBatchPermanentDeleteIsOpen(false);
    setBatchShareIsOpen(false);
  }, []);

  useEffect(() => {
    closeEditMode();
  }, [workspace?.id, currentView?.id, closeEditMode]);

  useEffect(() => {
    if (!batchShareIsOpen && !batchReopenIsOpen && !batchPermanentDeleteIsOpen) return;
    const dismissDialog = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing ||
          document.querySelector('.dialog-backdrop .dialog-header button:disabled')) return;
      event.preventDefault();
      setBatchShareIsOpen(false);
      setBatchReopenIsOpen(false);
      setBatchPermanentDeleteIsOpen(false);
    };
    window.addEventListener('keydown', dismissDialog);
    return () => window.removeEventListener('keydown', dismissDialog);
  }, [batchShareIsOpen, batchReopenIsOpen, batchPermanentDeleteIsOpen]);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const startTaskLongPress = useCallback((
    event: ReactPointerEvent<HTMLElement>,
    taskItemId: string,
  ) => {
    if (
      event.button !== 0 ||
      editModeIsEnabled ||
      focusModeIsEnabled ||
      isTextEditingTarget(event.target)
    ) {
      return;
    }

    clearLongPressTimer();
    longPressHandledRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      setEditModeIsEnabled(true);
      setSelectedTaskIds((currentIds) =>
        currentIds.includes(taskItemId) ? currentIds : [...currentIds, taskItemId],
      );
      longPressHandledRef.current = true;
      longPressTimerRef.current = null;
    }, 420);
  }, [clearLongPressTimer, editModeIsEnabled, focusModeIsEnabled]);

  useEffect(() => () => clearLongPressTimer(), [clearLongPressTimer]);

  const leaving = useRef(false);
  const closeFocusedTask = useCallback(async (destination: 'default' | 'board' | 'parent' | TaskItemSummaryResponse = 'default') => {
    if (leaving.current || !onBeforeTaskNavigation()) return;
    leaving.current = true;
    try {
      for (const id of archivedAt ? [] : pendingDeletedNoteIds) {
        await onDeleteTimelineEntry(id);
        setPendingDeletedNoteIds((current) => current.filter((entry) => entry !== id));
      }
      if (typeof destination === 'string') onCloseTaskItem(destination);
      else onSelectTaskItem(destination.id, destination.workspaceId, 'parent');
    } catch {
      // The failed deletion was reported. Stay here so the user can retry or undo.
    } finally {
      leaving.current = false;
    }
  }, [archivedAt, onBeforeTaskNavigation, onCloseTaskItem, onDeleteTimelineEntry, onSelectTaskItem, pendingDeletedNoteIds]);

  const openCreateTask = useCallback(() => {
    if (archiveViewIsActive) return;
    if (workspaceIsSystemAllTasks) {
      if (creatableWorkspaces.length === 0) {
        onShowToast(t('createBoardBeforeTasks'), 'error');
        window.dispatchEvent(new CustomEvent('dumptether:open-board-create'));
        return;
      }

      if (focusedTaskItem || draftTaskIsOpen) {
        return;
      }

      setDraftTaskTarget({
        workspaceId: '',
        workspaceName: t('chooseBoard'),
        workspaceColor: null,
        projects: [],
        selectedProjectId: '',
      });
      setDraftTaskIsOpen(true);
      return;
    }

    const targetWorkspace = workspace;

    if (!targetWorkspace?.id) {
      onShowToast(t('createBoardBeforeTasks'), 'error');
      return;
    }

    if (!canCreateTask) {
      onShowToast(t('boardAccessCannotCreateTasks'), 'error');
      return;
    }

    if (focusedTaskItem || draftTaskIsOpen) {
      return;
    }

    setDraftTaskTarget({
      workspaceId: targetWorkspace.id,
      workspaceName: targetWorkspace.name,
      workspaceColor: targetWorkspace.color,
      projects,
      selectedProjectId: selectedProjectIds[0] ?? '',
    });
    setDraftTaskIsOpen(true);
  }, [
    archiveViewIsActive,
    canCreateTask,
    creatableWorkspaces,
    draftTaskIsOpen,
    focusedTaskItem,
    onShowToast,
    projects,
    selectedProjectIds,
    t,
    workspace,
    workspaceIsSystemAllTasks,
  ]);

  const openCloudSync = useCallback((workspaceId: string | null | undefined) => {
    if (!workspaceId) {
      onShowToast(t('noBoardSelected'), 'error');
      return;
    }

    setCloudSyncWorkspaceId(workspaceId);
    setCloudSyncIsOpen(true);
  }, [onShowToast, t]);

  useEffect(() => {
    if (!selectedTaskId) {
      return undefined;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isTextEditingTarget(event.target) ||
          document.querySelector('[aria-modal="true"], dialog[open], .dialog-backdrop')) {
        return;
      }

      void closeFocusedTask();
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeFocusedTask, selectedTaskId]);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isTextEditingTarget(event.target)) {
        return;
      }

      if (document.querySelector('[aria-modal="true"], dialog[open], .dialog-backdrop')) return;

      if (event.altKey && event.key.toLowerCase() === 'n' && !editModeIsEnabled) {
        event.preventDefault();
        openCreateTask();
      }

      if (event.altKey && event.key.toLowerCase() === 'x') {
        event.preventDefault();
        if (canUseBatchActions && visibleTaskItems.length > 0) {
          if (editModeIsEnabled) {
            closeEditMode();
          } else {
            setEditModeIsEnabled(true);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUseBatchActions, closeEditMode, editModeIsEnabled, openCreateTask, visibleTaskItems.length]);

  return (
    <section
      className="task-board"
      aria-labelledby="task-board-title"
      data-focus-mode={focusModeIsEnabled}
      data-loading={isLoading && !focusModeIsEnabled}
      data-refreshing={isRefreshing && !focusModeIsEnabled}
    >
      {!focusModeIsEnabled ? (
        <div className="folder-head">
          <WorkspaceHeader
            archiveModeIsActive={archiveViewIsActive}
            sort={wallSort}
            onChangeSort={setWallSort}
            onCreateProject={onCreateProject}
            onDeleteProject={onDeleteProject}
            onSelectProjectFilter={toggleProjectFilter}
            onUpdateProject={onUpdateProject}
            onUpdateWorkspace={onUpdateWorkspace}
            onCreateWorkspaceInvitation={onCreateWorkspaceInvitation}
            onRemoveWorkspaceMember={onRemoveWorkspaceMember}
            onRevokeWorkspaceInvitation={onRevokeWorkspaceInvitation}
            onUpdateWorkspaceMemberRole={onUpdateWorkspaceMemberRole}
            colorOptions={colorOptions}
            invitations={workspaceInvitations}
            members={workspaceMembers}
            projects={projects}
            selectedProjectIds={selectedProjectIds}
            t={t}
            workspace={workspace}
            canManageWorkspaceMetadata={canManageWorkspaceMetadata}
            canManageSharing={canManageSharing}
            canSyncWorkspace={
              localDesktopSessionIsActive &&
              hasWorkspace &&
              !workspaceIsSystemAllTasks &&
              currentUserOwnsWorkspace
            }
            onOpenCloudSync={() => openCloudSync(workspace?.id)}
            syncRoot={syncRoot}
          />
          <TaskFilterBar
            filters={filters}
            filtersAreActive={filtersAreActive}
            onChange={setFilters}
            onReset={() => setFilters(emptyTaskWallFilters)}
            options={{
              ...filterOptions,
              statuses: uniqueSorted([...filterOptions.statuses, ...statusOptions]),
            }}
            t={t}
          />
        </div>
      ) : null}

      <div className="task-grid" ref={wallRef} aria-busy={isLoading}>
        {!isLoading && displayedTaskItems.length === 0 ? (
          <p className="empty-copy board-empty">
            {!hasWorkspace
              ? t('noBoardSelected')
              : filtersAreActive
              ? t('noTasksMatch')
              : t('noTasks')}
          </p>
        ) : null}

        {draftTaskIsOpen ? (
          <DraftTaskCard
            onCancel={() => {
              setDraftTaskIsOpen(false);
              setDraftTaskTarget(null);
            }}
            onSubmit={async (title, options) => {
              const createdTask = await onCreateTaskItem(title, options);
              if (!createdTask) return false;
              setDraftTaskIsOpen(false);
              setDraftTaskTarget(null);
              onSelectTaskItem(createdTask.id, createdTask.workspaceId, 'wall');
              return true;
            }}
            onListProjects={workspaceIsSystemAllTasks ? onListDraftProjects : undefined}
            onWorkspaceChange={workspaceIsSystemAllTasks
              ? (workspaceId) => {
                  const targetWorkspace = creatableWorkspaces.find((candidate) =>
                    candidate.id === workspaceId) ?? null;
                  setDraftTaskTarget({
                    workspaceId: targetWorkspace?.id ?? '',
                    workspaceName: targetWorkspace?.name ?? '',
                    workspaceColor: targetWorkspace?.color ?? null,
                    projects: [],
                    selectedProjectId: '',
                  });
                }
              : undefined}
            projects={draftTaskTarget?.projects ?? projects}
            selectedProjectId={draftTaskTarget?.selectedProjectId ?? selectedProjectIds[0] ?? ''}
            t={t}
            workspaceColor={draftTaskTarget?.workspaceColor ?? workspace?.color ?? null}
            workspaceId={draftTaskTarget?.workspaceId ?? workspace?.id ?? ''}
            workspaceName={draftTaskTarget?.workspaceName ?? workspace?.name ?? t('board')}
            workspaceOptions={workspaceIsSystemAllTasks ? creatableWorkspaces : []}
          />
        ) : null}

        {selectedTaskId && !focusedTaskItem ? (
          <div className="task-card task-card-pending-detail">
            <div className="task-card-detail" aria-busy={isLoadingDetail}>
              <div className="task-detail-loading-indicator">
                <BoardLoadingState compact t={t} />
              </div>
            </div>
          </div>
        ) : null}

        {displayedTaskItems.map((taskItem) => {
          const isExpanded = selectedTaskId === taskItem.id ||
            selectedTask?.parentTaskItemId === taskItem.id;
          const isSelectedForEdit = selectedTaskIds.includes(taskItem.id);
          const taskCategoryNames = splitTaskCategories(taskItem.category);
          const sourceWorkspace = workspaceIsSystemAllTasks
            ? workspaces.find((candidate) => candidate.id === taskItem.workspaceId) ?? null
            : null;

          return (
            <article
              className="task-card"
              data-shows-workspace-source={Boolean(sourceWorkspace)}
              data-expanded={isExpanded}
              data-edit-selected={isSelectedForEdit}
              data-edit-mode={editModeIsEnabled}
              data-state={getTaskState(taskItem)}
              key={taskItem.id}
              style={{
                ...getTaskCardStyle(taskItem.color),
                '--pin-angle': pinAngle(taskItem.id),
                '--task-workspace-color': boardAccent(taskItem.workspaceId, sourceWorkspace?.color),
              } as CSSProperties}
            >
              {editModeIsEnabled && !isExpanded ? (
                <span
                  className="task-edit-selector"
                  aria-hidden="true"
                  data-selected={isSelectedForEdit}
                >
                  {isSelectedForEdit ? <Icon name="check" /> : null}
                </span>
              ) : null}
              <div className="task-card-button">
                <button
                  type="button"
                  aria-label={taskItem.title}
                  aria-pressed={editModeIsEnabled ? isSelectedForEdit : undefined}
                  className="task-card-open"
                  onClick={() => {
                    if (longPressHandledRef.current) {
                      longPressHandledRef.current = false;
                      return;
                    }

                    if (editModeIsEnabled) {
                      toggleSelectedTask(taskItem.id);
                      return;
                    }

                    onSelectTaskItem(taskItem.id, taskItem.workspaceId, 'wall');
                  }}
                  onPointerCancel={clearLongPressTimer}
                  onPointerDown={(event) => startTaskLongPress(event, taskItem.id)}
                  onPointerLeave={clearLongPressTimer}
                  onPointerUp={clearLongPressTimer}
                />
                {sourceWorkspace ? (
                  <span
                    className="task-card-workspace-source"
                    title={`${t('board')}: ${formatWorkspaceName(sourceWorkspace.name, t)}`}
                  >
                    <span aria-hidden="true" className="task-card-workspace-source-dot" />
                    {formatWorkspaceName(sourceWorkspace.name, t)}
                  </span>
                ) : null}
                <span className="task-card-topline">
                  <span className="task-card-title">{taskItem.title}</span>
                  {taskItem.noteCount > 0 ? (
                    <span className="note-count">{taskItem.noteCount}</span>
                  ) : null}
                  {taskItem.subtaskCount > 0 && !taskItem.subtaskPreviews?.length ? (
                    <span className="subtask-stack-count" title={`${taskItem.subtaskCount} ${t('subtaskCount')}`}>
                      {taskItem.subtaskCount}
                    </span>
                  ) : null}
                  {taskItem.shares.length > 0 ? (
                    <span className="note-count share-count" title={t('sharing')}>
                      <Icon name="user" />
                      {taskItem.shares.length}
                    </span>
                  ) : null}
                  <TaskSyncIndicator syncState={taskItem.syncState} t={t} />
                </span>
                <span className="task-card-main">
                  <span className="task-card-latest">
                    {taskItem.latestTimelineEntry ? (
                      <>
                        <span className="task-card-latest-date">
                          {formatFullDate(taskItem.latestTimelineEntry.occurredAt)}
                        </span>
                        {taskItem.latestTimelineEntry.details ?? taskItem.latestTimelineEntry.summary}
                      </>
                    ) : (
                      taskItem.description || t('noNotesYet')
                    )}
                  </span>
                </span>
                <ChecklistProgress counts={taskItem} t={t} />
                {!!taskItem.subtaskPreviews?.length && (
                  <SubtaskPreviews
                    subtasks={taskItem.subtaskPreviews}
                    expanded={expandedParents.has(taskItem.id)}
                    selecting={editModeIsEnabled}
                    onToggle={() => setExpandedParents((current) => {
                      const next = new Set(current);
                      if (next.has(taskItem.id)) next.delete(taskItem.id);
                      else next.add(taskItem.id);
                      return next;
                    })}
                    onOpen={(id) => onSelectTaskItem(id, taskItem.workspaceId, 'wall')}
                    t={t}
                  />
                )}
                <div className="paper-tags">
                  {taskItem.status && (
                    <span className="paper-status" title={t('status')} style={getContextChipStyle(statusColors[taskItem.status] ?? null)}>
                      <Icon name="status" />{taskItem.status}
                    </span>
                  )}
                  {taskCategoryNames.length > 0 && (
                    <span className="paper-categories" title={taskCategoryNames.join(', ')}>
                      <Icon name="tag" />
                      {taskCategoryNames.slice(0, 2).map(name => (
                        <span key={name} style={getContextChipStyle(projectByName.get(name.toLowerCase())?.color ?? null)}>{name}</span>
                      ))}
                      {taskCategoryNames.length > 2 && <b>+{taskCategoryNames.length - 2}</b>}
                    </span>
                  )}
                </div>
                <footer className="paper-dates">
                  {taskItem.archivedAt ? (
                    <time dateTime={taskItem.archivedAt}><Icon name="archive" />{t('archivedOn')} {formatFullDate(taskItem.archivedAt)}</time>
                  ) : (
                    <>
                      <time dateTime={taskItem.lastTouchedAt} title={t('lastUpdated') + ' ' + formatFullDate(taskItem.lastTouchedAt)}>
                        <Icon name="clock" />{formatRelativeDate(taskItem.lastTouchedAt)}
                      </time>
                      {taskItem.followUpAt && (
                        <time className="follow-up-chip" data-tone={getFollowUpTone(taskItem.followUpAt)}
                          dateTime={taskItem.followUpAt} title={t('followUpDate')}>
                          <Icon name="calendarX" />{formatFullDate(taskItem.followUpAt)}
                        </time>
                      )}
                    </>
                  )}
                </footer>
              </div>

              {isExpanded ? (
                <div className="task-card-detail" aria-busy={isLoadingDetail}>
                  {!selectedTask || selectedTask.id !== selectedTaskId || (
                    selectedTask.id !== taskItem.id &&
                    selectedTask.parentTaskItemId !== taskItem.id
                  ) ? (
                    <div className="task-detail-loading-indicator">
                      <BoardLoadingState compact t={t} />
                    </div>
                  ) : (
                    <TaskDetail
                      key={selectedTask.id}
                      archivedAt={archivedAt}
                      readOnly={Boolean(
                        (focusedTaskWorkspace?.role && isReadOnlyRole(focusedTaskWorkspace.role)) ||
                        (!workspaceIsSystemAllTasks && currentUserHasReadOnlyWorkspaceAccess))}
                      onAddTimelineEntry={onAddTimelineEntry}
                      onCreateSubtask={(requestBody) => onCreateSubtask(selectedTask, requestBody)}
                      onListSubtasks={() => onListSubtasks(selectedTask)}
                      onOpenSubtask={(subtask) => void closeFocusedTask(subtask)}
                      onArchive={onArchive}
                      onDeleteSubtask={() => onDeleteSubtask(
                        parentTask ?? selectedTask,
                        selectedTask.id,
                      )}
                      onClose={closeFocusedTask}
                      onOpenBoard={() => closeFocusedTask('board')}
                      onOpenParent={() => closeFocusedTask('parent')}
                      onReopen={onReopen}
                      onQueueDeleteTimelineEntry={(entryId) =>
                        setPendingDeletedNoteIds((currentIds) =>
                          currentIds.includes(entryId) ? currentIds : [...currentIds, entryId],
                        )}
                      onUndoDeleteTimelineEntry={(entryId) =>
                        setPendingDeletedNoteIds((currentIds) =>
                          currentIds.filter((currentId) => currentId !== entryId),
                        )}
                      onCreateTaskShareLink={onCreateTaskShareLink}
                      onRevokeTaskShare={onRevokeTaskShare}
                      onUpdateTaskShareRole={onUpdateTaskShareRole}
                      onUpdateTaskItem={onUpdateTaskItem}
                      onUpdateTimelineEntry={onUpdateTimelineEntry}
                      onUnsavedChangesChange={onUnsavedChangesChange}
                      cloudConnected={cloudSyncAccount?.isConnected}
                      onRequestSync={localDesktopSessionIsActive
                        ? (request) => onSyncWorkspaceWithCloud(selectedTask.workspaceId, request)
                        : undefined}
                      colorOptions={colorOptions}
                      canCreateSubtasks={canCreateSubtasks}
                      canManageSharing={canManageSharing && !selectedTask.parentTaskItemId}
                      canDeleteSubtask={Boolean(
                        focusedTaskWorkspace &&
                        (!focusedTaskWorkspace.role || isOwnerRole(focusedTaskWorkspace.role)) &&
                        !workspaceIsCloudImported,
                      )}

                      pendingDeletedNoteIds={pendingDeletedNoteIds}
                      projects={projects}
                      statusOptions={statusOptions}
                      statusColors={statusColors}
                      boardColor={boardAccent(selectedTask.workspaceId, focusedTaskWorkspace?.color)}
                      workspaceName={focusedTaskWorkspace?.name ?? workspace?.name ?? t('board')}
                      parentTaskTitle={parentTask?.title ?? null}
                      t={t}
                      taskItem={selectedTask}
                    />
                  )}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {(isLoading || isRefreshing) && !focusModeIsEnabled ? (
        <div className="board-loading-indicator">
          <BoardLoadingState compact t={t} />
        </div>
      ) : null}
      {!isLoading &&
      (canCreateTask || (canUseBatchActions && visibleTaskItems.length > 0)) &&
      !focusModeIsEnabled ? (
        <FloatingBoardActions
          archiveModeIsActive={archiveViewIsActive}
          canCreateTask={canCreateTask}
          editModeIsEnabled={editModeIsEnabled}
          taskCount={visibleTaskItems.length}
          colorOptions={colorOptions}
          onBatchUpdate={async (requestBody) => {
            await onUpdateTaskItems(selectedTaskIds, requestBody);
            setSelectedTaskIds([]);
          }}
          onCopyTaskItemsToWorkspace={async (workspaceId) => {
            await onCopyTaskItemsToWorkspace(selectedTaskIds, workspaceId);
            setSelectedTaskIds([]);
            closeEditMode();
          }}
          onOpenCreateTask={openCreateTask}
          onOpenBatchArchive={() => {
            void (async () => {
              await onArchiveTaskItems(selectedTaskIds);
              closeEditMode();
            })();
          }}
          onOpenBatchReopen={() => setBatchReopenIsOpen(true)}
          onOpenBatchPermanentDelete={() => {
            if (taskItems.some((item) => item.subtaskCount > 0 && selectedTaskIds.includes(item.id))) {
              onShowToast(t('archivedHasChildren'), 'error');
              return;
            }
            setBatchPermanentDeleteIsOpen(true);
          }}
          onOpenBatchShare={() => setBatchShareIsOpen(true)}
          onToggleEditMode={() =>
            editModeIsEnabled ? closeEditMode() : setEditModeIsEnabled(true)}
          selectedTaskCount={selectedTaskIds.length}
          canManageSharing={canManageSharing}
          canPermanentlyDelete={selectedTaskIds.length === 0
            ? workspaceIsSystemAllTasks
              ? workspaces.some((candidate) =>
                  !isSystemAllTasksWorkspace(candidate) &&
                  !isTaskShareWorkspace(candidate) &&
                  (!candidate.role || isOwnerRole(candidate.role)))
              : currentUserOwnsWorkspace && !workspaceIsTaskShareOnly
            : selectedTaskIds.every((taskItemId) => {
                const selectedItem = taskItems.find((taskItem) => taskItem.id === taskItemId);
                const selectedItemWorkspace = selectedItem
                  ? workspaces.find((candidate) => candidate.id === selectedItem.workspaceId)
                  : null;
                return Boolean(
                  selectedItemWorkspace &&
                  !isTaskShareWorkspace(selectedItemWorkspace) &&
                  (!selectedItemWorkspace.role || isOwnerRole(selectedItemWorkspace.role)),
                );
              })}
          projects={projects}
          statusOptions={statusOptions}
          t={t}
          workspaces={workspaces}
        />
      ) : null}
      {batchShareIsOpen ? (
        <ShareDialog
          batch
          existingTaskShares={[]}
          onClose={() => setBatchShareIsOpen(false)}
          onCreate={async (email, role) =>
            await onCreateTaskShareLinks({
              email,
              taskItemIds: selectedTaskIds,
              role: role as TaskItemShareRole,
            })}
          onRevokeTaskShare={undefined}
          pendingInvitations={[]}
          roleMode="task"
          t={t}
          title={`${selectedTaskIds.length} ${t('selectedTasks')}`}
        />
      ) : null}
      {batchReopenIsOpen ? (
        <ReopenDialog
          onClose={() => setBatchReopenIsOpen(false)}
          onReopen={async (note) => {
            await onReopenTaskItems(selectedTaskIds, note);
            closeEditMode();
          }}
          t={t}
          taskTitle={`${selectedTaskIds.length} ${t('selectedTasks')}`}
        />
      ) : null}
      {batchPermanentDeleteIsOpen ? (
        <PermanentDeleteDialog
          count={selectedTaskIds.length}
          onClose={() => setBatchPermanentDeleteIsOpen(false)}
          onDelete={async () => {
            await onDeleteTaskItemsPermanently(selectedTaskIds);
            closeEditMode();
          }}
          t={t}
        />
      ) : null}
      {cloudSyncIsOpen && cloudSyncWorkspaceId ? (
        <CloudSyncDialog
          cloudAccount={cloudSyncAccount}
          onClose={() => {
            setCloudSyncIsOpen(false);
            setCloudSyncWorkspaceId(null);
          }}
          onSync={(requestBody) => onSyncWorkspaceWithCloud(cloudSyncWorkspaceId, requestBody)}
          taskItems={taskItems.filter((task) => task.workspaceId === cloudSyncWorkspaceId)}
          t={t}
          workspaceName={
            workspaces.find((candidate) => candidate.id === cloudSyncWorkspaceId)?.name ??
            workspace?.name ??
            t('board')
          }
        />
      ) : null}
    </section>
  );
}

// Keep each pin in place across filtering, reordering and live refreshes.
function pinAngle(id: string) {
  let seed = 0;
  for (const character of id) {
    seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
  }
  return `${(seed >>> 0) % 87 - 43}deg`;
}

function sortTaskItems(
  taskItems: TaskItemSummaryResponse[],
  sort: SavedViewSort,
) {
  const field = sort.field ?? 'lastTouchedAt';
  const direction = sort.direction === 'asc' ? 1 : -1;

  return [...taskItems].sort((left, right) => {
    const leftValue = getTaskSortValue(left, field);
    const rightValue = getTaskSortValue(right, field);

    if (leftValue === null || rightValue === null) {
      if (leftValue === rightValue) {
        return left.title.localeCompare(right.title, undefined, { sensitivity: 'base' });
      }

      return leftValue === null ? 1 : -1;
    }

    const comparison = leftValue.localeCompare(rightValue, undefined, {
      numeric: true,
      sensitivity: 'base',
    });

    return comparison === 0
      ? left.title.localeCompare(right.title, undefined, { sensitivity: 'base' })
      : comparison * direction;
  });
}

function getTaskSortValue(
  taskItem: TaskItemSummaryResponse,
  field: NonNullable<SavedViewSort['field']>,
) {
  switch (field) {
    case 'createdAt':
      return taskItem.createdAt;
    case 'followUpAt':
      return taskItem.followUpAt;
    case 'title':
      return taskItem.title;
    case 'status':
      return taskItem.status ?? '';
    case 'lastTouchedAt':
    default:
      return taskItem.lastTouchedAt;
  }
}
