import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ColorPickerPopover } from '../../components/ColorPickerPopover';
import { Icon } from '../../components/Icon';
import { TaskSyncIndicator } from '../../components/TaskSyncIndicator';
import {
  formatFullDate,
  formatRelativeDate,
  toDateInputValue,
} from '../../appUtils';
import { InlineTextEditor } from '../../components/InlineTextEditor';
import { TaskDescription } from './TaskDescription';
import { ChecklistProgress } from '../../components/ChecklistProgress';
import type { NoteActions } from '../timeline/useTaskNotes';
import { FieldValueList } from '../../fieldRenderers';
import { type Translate } from '../../localization';
import {
  getContextChipStyle,
  getFollowUpTone,
  getPrimaryProjectIdForCategories,
  getProjectsForTaskCategories,
  getTaskCardStyle,
  joinTaskCategories,
  splitTaskCategories,
} from '../../taskUtils';
import { TimelinePanel } from '../timeline/TimelinePanel';
import { SubtaskWall } from './subtasks/SubtaskWall';
import './ArchiveNotice.css';
import { DeleteSubtaskDialog, ReopenDialog } from './TaskDialogs';
import { TaskShareStrip } from '../sharing/ShareDialog';
import { CategoryMultiSelect } from './CategoryMultiSelect';
import type {
  CreateTaskShareRequest,
  CreateTaskItemRequest,
  ProjectResponse,
  TaskItemDetailResponse,
  TaskItemSummaryResponse,
  TaskShareLinkResponse,
  UpdateTaskItemRequest,
  UpdateTaskShareRequest,
} from '../../types';

interface TaskDetailProps extends NoteActions {
  archivedAt: string | null | undefined;
  readOnly: boolean;
  canCreateSubtasks: boolean;
  canManageSharing: boolean;
  canDeleteSubtask: boolean;
  colorOptions: string[];
  onCreateSubtask: (requestBody: CreateTaskItemRequest) => Promise<TaskItemDetailResponse>;
  onListSubtasks: () => Promise<TaskItemSummaryResponse[]>;
  onOpenSubtask: (taskItem: TaskItemSummaryResponse) => void;
  onArchive: () => Promise<void>;
  onDeleteSubtask: () => Promise<void>;
  onClose: () => Promise<void>;
  onOpenBoard: () => Promise<void>;
  onOpenParent: () => Promise<void>;
  onRequestSync: () => void;
  onReopen: (note?: string) => Promise<void>;
  onUnsavedChangesChange: (hasUnsavedChanges: boolean) => void;
  onCreateTaskShareLink: (
    taskItemId: string,
    requestBody: CreateTaskShareRequest,
  ) => Promise<TaskShareLinkResponse>;
  onQueueDeleteTimelineEntry: (entryId: string) => void;
  onRevokeTaskShare: (taskItemId: string, shareId: string) => Promise<void>;
  onUndoDeleteTimelineEntry: (entryId: string) => void;
  onUpdateTaskItem: (requestBody: UpdateTaskItemRequest) => Promise<void>;
  onUpdateTaskShareRole: (
    taskItemId: string,
    shareId: string,
    requestBody: UpdateTaskShareRequest,
  ) => Promise<TaskItemDetailResponse>;

  pendingDeletedNoteIds: string[];
  projects: ProjectResponse[];
  statusOptions: string[];
  statusColors: Record<string, string>;
  workspaceName: string;
  boardColor: string;
  parentTaskTitle: string | null;
  t: Translate;
  taskItem: TaskItemDetailResponse;
}

export function TaskDetail({
  archivedAt,
  readOnly,
  canCreateSubtasks,
  canManageSharing,
  canDeleteSubtask,
  colorOptions,
  onAddTimelineEntry,
  onCreateSubtask,
  onListSubtasks,
  onOpenSubtask,
  onArchive,
  onDeleteSubtask,
  onClose,
  onOpenBoard,
  onOpenParent,
  onRequestSync,
  onReopen,
  onUnsavedChangesChange,
  onCreateTaskShareLink,
  onQueueDeleteTimelineEntry,
  onRevokeTaskShare,
  onUndoDeleteTimelineEntry,
  onUpdateTaskItem,
  onUpdateTaskShareRole,
  onUpdateTimelineEntry,
  pendingDeletedNoteIds,
  projects,
  statusOptions,
  statusColors,
  workspaceName,
  boardColor,
  parentTaskTitle,
  t,
  taskItem,
}: TaskDetailProps) {
  const closeLabel = taskItem.parentTaskItemId ? t('back') : t('backToWall');
  const locked = readOnly || Boolean(archivedAt);
  const canReopen = archivedAt && !readOnly && !taskItem.parentTaskItemId;
  const [reopenDialogIsOpen, setReopenDialogIsOpen] = useState(false);
  const [deleteDialogIsOpen, setDeleteDialogIsOpen] = useState(false);
  const [subtasks, setSubtasks] = useState<TaskItemSummaryResponse[]>([]);
  const [subtasksAreLoading, setSubtasksAreLoading] = useState(true);
  const [subtaskError, setSubtaskError] = useState<string | null>(null);
  const onListSubtasksRef = useRef(onListSubtasks);
  const dirty = useRef({ description: false, notes: false });
  const reportNotes = useCallback((value: boolean) => {
    dirty.current.notes = value;
    onUnsavedChangesChange(value || dirty.current.description);
  }, [onUnsavedChangesChange]);
  useEffect(() => () => onUnsavedChangesChange(false), [onUnsavedChangesChange]);

  const legacyFields = taskItem.template?.fields.filter((field) => field.scope === 'Header' &&
    taskItem.builtInTemplateKind !== 'Basic' &&
    taskItem.fieldValues.some((value) => value.fieldDefinitionId === field.id)) ?? [];

  useEffect(() => {
    onListSubtasksRef.current = onListSubtasks;
  }, [onListSubtasks]);

  const loadSubtasks = useCallback(async () => {
    setSubtasksAreLoading(true);
    setSubtaskError(null);
    try {
      setSubtasks(await onListSubtasksRef.current());
    } catch {
      setSubtaskError(t('subtaskCreateFailed'));
    } finally {
      setSubtasksAreLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (taskItem.parentTaskItemId) {
      setSubtasks([]);
      setSubtasksAreLoading(false);
      setSubtaskError(null);
      return;
    }

    void loadSubtasks();
  }, [loadSubtasks, taskItem.id, taskItem.lastTouchedAt, taskItem.parentTaskItemId]);

  const checkedPending = taskItem.timelineEntries.filter((entry) =>
    entry.isChecked != null && pendingDeletedNoteIds.includes(entry.id));

  return (
    <section className="task-detail" aria-label={taskItem.title}>
      <header className="task-detail-header focused-header" style={getTaskCardStyle(taskItem.color)}>
        <div className="task-folder-row">
          <button
            className="paper-action paper-action--quiet header-back-target"
            aria-label={closeLabel}
            title={closeLabel}
            type="button"
            onClick={() => void onClose()}
          >
            <Icon name="back" />
            <span>{closeLabel}</span>
          </button>
          <nav className="task-detail-breadcrumb" aria-label={t('taskPath')}>
            <button onClick={() => void onOpenBoard()} type="button" style={{ borderTopColor: boardColor }}>
              <Icon name="folder" /><span>{workspaceName}</span>
            </button>
            <span aria-hidden="true">›</span>
            {taskItem.parentTaskItemId && (
              <>
                <button onClick={() => void onOpenParent()} type="button">
                  {parentTaskTitle ?? t('backToParent')}
                </button>
                <span aria-hidden="true">›</span>
              </>
            )}
            <strong aria-current="page">{taskItem.title}</strong>
          </nav>
        </div>
        <TaskHeaderEditor
          readOnly={locked}
          onUpdateTaskItem={onUpdateTaskItem}
          projects={projects}
          statusOptions={statusOptions}
          statusColors={statusColors}
          t={t}
          taskItem={taskItem}
        >
          <div className="task-context">
            <TaskDescription
              description={taskItem.description}
              readOnly={locked}
              onSave={(description) => onUpdateTaskItem({ description })}
              onDirty={(value) => {
                dirty.current.description = value;
                onUnsavedChangesChange(value || dirty.current.notes);
              }}
              t={t}
            />
            <ChecklistProgress counts={{
              checkedCount: taskItem.checkedCount - checkedPending.filter((entry) => entry.isChecked).length,
              checkboxCount: taskItem.checkboxCount - checkedPending.length,
            }} t={t} />
          </div>
        </TaskHeaderEditor>

        <div className="detail-actions">
          <TaskSyncIndicator
            onRetry={onRequestSync}
            syncState={taskItem.syncState}
            t={t}
          />
          {!locked ? (
            <ColorPickerPopover
              color={taskItem.color ?? ''}
              colorOptions={colorOptions}
              label={t('taskColor')}
              onChange={(color) => void onUpdateTaskItem({ color })}
              t={t}
            />
          ) : null}
          {locked ? null : taskItem.parentTaskItemId ? (
            canDeleteSubtask ? (
              <button
                className="paper-action paper-action--danger"
                aria-label={t('deleteSubtask')}
                title={t('deleteSubtask')}
                onClick={() => setDeleteDialogIsOpen(true)}
                type="button"
              >
                <Icon name="trash" />
                <span>{t('deleteSubtask')}</span>
              </button>
            ) : null
          ) : (
            <button
              className="paper-action"
              aria-label={t('archiveAction')}
              title={t('archiveAction')}
              onClick={() => void onArchive()}
              type="button"
            >
              <Icon name="archive" />
              <span>{t('archiveAction')}</span>
            </button>
          )}
        </div>
        <div className="task-dates">
          <span>{t('created')} {formatFullDate(taskItem.createdAt)}</span>
          <span>{t('lastUpdated')} {archivedAt ? formatFullDate(taskItem.lastTouchedAt) : formatRelativeDate(taskItem.lastTouchedAt)}</span>
        </div>
        {canManageSharing && (!archivedAt || taskItem.shares.some((share) => !share.revokedAt)) ? (
          <div className="task-detail-share-corner">
            <TaskShareStrip
              onCreateTaskShareLink={onCreateTaskShareLink}
              onRevokeTaskShare={onRevokeTaskShare}
              onUpdateTaskShareRole={onUpdateTaskShareRole}
              t={t}
              taskItem={taskItem}
            />
          </div>
        ) : null}
        {archivedAt && (
          <aside className="archive-notice" aria-label={t('archivedTask')}>
            <div>
              <strong><Icon name="archive" /> {t('archivedOn')} <time dateTime={archivedAt}>{formatFullDate(archivedAt)}</time></strong>
              <p>{t(taskItem.parentTaskItemId ? 'archivedSubtaskHelp' : 'archivedTaskHelp')}</p>
            </div>
            {taskItem.parentTaskItemId ? (
              <button className="paper-action paper-action--primary" type="button" onClick={() => void onOpenParent()}>
                <Icon name="back" /> {t('backToParent')}
              </button>
            ) : canReopen ? (
              <button className="paper-action paper-action--primary" type="button" onClick={() => setReopenDialogIsOpen(true)}>
                <Icon name="undo" /> {t('reopenTask')}
              </button>
            ) : null}
          </aside>
        )}
      </header>

      {!taskItem.parentTaskItemId ? (
        <SubtaskWall
          t={t}
          accentColor={taskItem.color}
          canCreate={canCreateSubtasks && !locked}
          error={subtaskError}
          isLoading={subtasksAreLoading}
          onCreate={async (requestBody) => {
            const created = await onCreateSubtask(requestBody);
            setSubtasks((current) => [created, ...current.filter((item) => item.id !== created.id)]);
          }}
          onOpenSubtask={onOpenSubtask}
          onRetry={() => void loadSubtasks()}
          parentTaskItemId={taskItem.id}
          strings={{
            heading: t('subtasks'),
            createPlaceholder: t('addSubtask'),
            createButtonLabel: t('addSubtask'),
            creatingLabel: t('saving'),
            loadingMessage: t('loadingSubtasks'),
            emptyMessage: t('noSubtasks'),
            errorMessage: t('subtaskCreateFailed'),
            createErrorMessage: t('subtaskCreateFailed'),
            retryLabel: t('retrySync'),
            formatNoteCount: (count) => `${count} ${t(count === 1 ? 'note' : 'noteCount')}`,
            formatSubtaskCount: (count) => `${count} ${t('subtaskCount')}`,
            formatUpdatedAt: archivedAt ? formatFullDate : formatRelativeDate,
          }}
          subtasks={subtasks}
        />
      ) : null}

      {legacyFields.length > 0 && (
        <FieldValueList fields={legacyFields} fieldValues={taskItem.fieldValues} />
      )}

      {canReopen && reopenDialogIsOpen && (
        <ReopenDialog
          singleTask
          onClose={() => setReopenDialogIsOpen(false)}
          onReopen={async (note) => {
            await onReopen(note);
            setReopenDialogIsOpen(false);
          }}
          taskTitle={taskItem.title}
          t={t}
        />
      )}
      {!locked && canDeleteSubtask && deleteDialogIsOpen ? (
        <DeleteSubtaskDialog
          onClose={() => setDeleteDialogIsOpen(false)}
          onDelete={async () => {
            await onDeleteSubtask();
            setDeleteDialogIsOpen(false);
          }}
          t={t}
          taskTitle={taskItem.title}
        />
      ) : null}
      <TimelinePanel
        task={taskItem}
        readOnly={locked}
        onAddTimelineEntry={onAddTimelineEntry}
        onDirtyChange={reportNotes}
        onQueueDeleteTimelineEntry={onQueueDeleteTimelineEntry}
        onUndoDeleteTimelineEntry={onUndoDeleteTimelineEntry}
        onUpdateTimelineEntry={onUpdateTimelineEntry}
        pendingDeletedNoteIds={pendingDeletedNoteIds}
        t={t}
      />

    </section>
  );
}

function TaskHeaderEditor({
  children,
  readOnly,
  onUpdateTaskItem,
  projects,
  statusOptions,
  statusColors,
  t,
  taskItem,
}: {
  children: ReactNode;
  readOnly: boolean;
  onUpdateTaskItem: (requestBody: UpdateTaskItemRequest) => Promise<void>;
  projects: ProjectResponse[];
  statusOptions: string[];
  statusColors: Record<string, string>;
  t: Translate;
  taskItem: TaskItemDetailResponse;
}) {
  const [title, setTitle] = useState(taskItem.title);
  const [status, setStatus] = useState(taskItem.status ?? '');
  const [category, setCategory] = useState(taskItem.category ?? '');
  const [categoryProjectId, setCategoryProjectId] = useState(taskItem.projectId ?? '');
  const [followUpDate, setFollowUpDate] = useState(toDateInputValue(taskItem.followUpAt));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [editingField, setEditingField] = useState<
    'title' | 'status' | 'category' | 'followUp' | null
  >(null);
  const editingFieldRef = useRef<typeof editingField>(null);
  const selectedCategoryNames = splitTaskCategories(category);
  const displayedProjects = getProjectsForTaskCategories(taskItem.category ?? category, projects);
  const displayedProject = taskItem.projectId
    ? projects.find((project) => project.id === taskItem.projectId) ?? displayedProjects[0] ?? null
    : displayedProjects[0] ?? null;
  const displayedCategoryLabel = splitTaskCategories(taskItem.category).join(', ') || t('noCategory');

  useEffect(() => {
    setTitle(taskItem.title);
    setStatus(taskItem.status ?? '');
    setCategory(taskItem.category ?? '');
    const taskCategoryNames = splitTaskCategories(taskItem.category);
    setCategoryProjectId(
      taskItem.projectId ??
      projects.find((project) =>
        taskCategoryNames.some((categoryName) =>
          categoryName.toLowerCase() === project.name.toLowerCase()))?.id ??
      '',
    );
    setFollowUpDate(toDateInputValue(taskItem.followUpAt));
    setSaveState('idle');
  }, [projects, taskItem]);

  useEffect(() => {
    setEditingField(null);
  }, [taskItem.id]);

  useEffect(() => {
    editingFieldRef.current = editingField;
  }, [editingField]);

  const clearEditingField = (field?: typeof editingField) => {
    if (!field || editingFieldRef.current === field) {
      setEditingField(null);
    }
  };

  const saveChanges = async (overrides: Partial<{
    title: string;
    status: string;
    category: string;
    projectId: string | null;
    followUpDate: string;
  }> = {}, options: { field?: typeof editingField; keepEditing?: boolean } = {}) => {
    if (readOnly) {
      return;
    }

    const nextTitle = (overrides.title ?? title).trim();
    const nextStatus = (overrides.status ?? status).trim();
    const nextCategory = joinTaskCategories(splitTaskCategories(overrides.category ?? category)) ?? '';
    const nextProjectId = Object.prototype.hasOwnProperty.call(overrides, 'projectId')
      ? overrides.projectId
      : Object.prototype.hasOwnProperty.call(overrides, 'category')
        ? getPrimaryProjectIdForCategories(nextCategory, projects)
        : categoryProjectId;
    const nextFollowUpDate = overrides.followUpDate ?? followUpDate;
    const normalizedFollowUpAt = nextFollowUpDate
      ? new Date(`${nextFollowUpDate}T12:00:00`).toISOString()
      : null;
    const normalizedNextProjectId = nextProjectId ?? '';
    const normalizedCurrentProjectId = taskItem.projectId ?? '';

    if (!nextTitle) {
      setTitle(taskItem.title);
      clearEditingField(options.field);
      return;
    }

    const hasChanges =
      nextTitle !== taskItem.title ||
      nextStatus !== (taskItem.status ?? '') ||
      nextCategory !== (joinTaskCategories(splitTaskCategories(taskItem.category)) ?? '') ||
      normalizedNextProjectId !== normalizedCurrentProjectId ||
      normalizedFollowUpAt !== taskItem.followUpAt;

    if (!hasChanges) {
      if (!options.keepEditing) {
        clearEditingField(options.field);
      }
      return;
    }

    setSaveState('saving');
    setIsSubmitting(true);
    try {
      await onUpdateTaskItem({
        title: nextTitle,
        status: nextStatus,
        category: nextCategory,
        projectId: nextProjectId || null,
        followUpAt: normalizedFollowUpAt,
      });
      setSaveState('saved');
      setTitle(nextTitle);
      setStatus(nextStatus);
      setCategory(nextCategory);
      setCategoryProjectId(nextProjectId ?? '');
      setFollowUpDate(nextFollowUpDate);
      if (!options.keepEditing) {
        clearEditingField(options.field);
      }
    } catch {
      setSaveState('error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const cancelTitle = useRef(false);

  if (readOnly) {
    return (
      <div className="task-header-editor">
        {taskItem.parentTaskItemId && <span className="subtask-kicker">{t('subtask')}</span>}
        <h2>{taskItem.title}</h2>
        {children}
        <div className="task-header-fields">
          {taskItem.status && (
            <span style={getContextChipStyle(statusColors[taskItem.status] ?? null)}>
              {taskItem.status}
            </span>
          )}
          {splitTaskCategories(taskItem.category).length > 0 ? (
            splitTaskCategories(taskItem.category).map((categoryName) => {
              const project = projects.find((candidate) =>
                candidate.name.toLowerCase() === categoryName.toLowerCase()) ?? null;

              return (
                <span key={categoryName} style={getContextChipStyle(project?.color ?? null)}>
                  {t('category')}: {categoryName}
                </span>
              );
            })
          ) : null}
          {taskItem.followUpAt && <span>{t('followUp')} · {formatFullDate(taskItem.followUpAt)}</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="task-header-editor">
      {taskItem.parentTaskItemId && <span className="subtask-kicker">{t('subtask')}</span>}
      <div className="task-title-row task-title-display-row">
        {editingField === 'title' ? (
          <InlineTextEditor
            singleLine
            aria-label={t('editTask')}
            autoFocus
            className="task-title-input"
            disabled={isSubmitting}
            onBlur={() => {
              if (!cancelTitle.current) void saveChanges({}, { field: 'title' });
            }}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              cancelTitle.current = true;
              setTitle(taskItem.title);
              setEditingField(null);
            }}
            required
            value={title}
          />
        ) : (
          <button
            className="heading-edit-trigger task-heading-trigger"
            onClick={(event) => {
              event.stopPropagation();
              cancelTitle.current = false;
              setEditingField('title');
            }}
            title={t('editTask')}
            type="button"
          >
            <h2>{taskItem.title}</h2>
            <Icon name="edit" />
          </button>
        )}
      </div>
      {children}
      <div className="task-header-fields">
        {editingField === 'status' ? (
          <select
            aria-label={t('status')}
            autoFocus
            disabled={isSubmitting}
            onBlur={() => void saveChanges({}, { field: 'status' })}
            onChange={(event) => {
              setStatus(event.target.value);
            }}
            value={status}
          >
            <option value="">{t('noStatus')}</option>
            {statusOptions.map((statusOption) => (
              <option key={statusOption} value={statusOption}>
                {statusOption}
              </option>
            ))}
          </select>
        ) : (
          <button
            className="task-meta-chip"
            data-empty={!taskItem.status}
            title={t('status')}
            style={getContextChipStyle(taskItem.status ? statusColors[taskItem.status] ?? null : null)}
            onClick={(event) => {
              event.stopPropagation();
              setEditingField('status');
            }}
            type="button"
          >
            {taskItem.status || t('status')}
          </button>
        )}
        {editingField === 'category' ? (
          <CategoryMultiSelect
            disabled={isSubmitting}
            onCancel={() => setEditingField(null)}
            onCommit={(nextCategories) => {
              const nextCategory = joinTaskCategories(nextCategories) ?? '';
              const nextProjectId = getPrimaryProjectIdForCategories(nextCategory, projects);
              setCategory(nextCategory);
              setCategoryProjectId(nextProjectId ?? '');
              void saveChanges(
                {
                  category: nextCategory,
                  projectId: nextProjectId,
                },
                { field: 'category' },
              );
            }}
            projects={projects}
            selectedCategories={selectedCategoryNames}
            t={t}
          />
        ) : (
          <button
            className="task-meta-chip"
            data-empty={!taskItem.category}
            title={t('category')}
            onClick={(event) => {
              event.stopPropagation();
              setEditingField('category');
            }}
            style={getContextChipStyle(displayedProject?.color ?? null)}
            type="button"
          >
            {taskItem.category ? displayedCategoryLabel : t('category')}
          </button>
        )}
        {editingField === 'followUp' ? (
          <input
            aria-label={t('followUpDate')}
            autoFocus
            disabled={isSubmitting}
            onBlur={() => void saveChanges({}, { field: 'followUp' })}
            onChange={(event) => {
              setFollowUpDate(event.target.value);
            }}
            type="date"
            value={followUpDate}
          />
        ) : (
          <button
            className="task-meta-chip follow-up-chip"
            data-empty={!taskItem.followUpAt}
            title={t('followUpDate')}
            data-tone={getFollowUpTone(taskItem.followUpAt)}
            onClick={(event) => {
              event.stopPropagation();
              setEditingField('followUp');
            }}
            type="button"
          >
            {taskItem.followUpAt ? formatFullDate(taskItem.followUpAt) : t('followUp')}
          </button>
        )}
        {saveState !== 'idle' ? (
          <span
            aria-label={saveState === 'error' ? t('saveFailed') : t('saved')}
            className="saving-copy"
            data-state={saveState}
            role="status"
            title={saveState === 'error' ? t('saveFailed') : t('saved')}
          />
        ) : null}
      </div>
    </div>
  );
}
