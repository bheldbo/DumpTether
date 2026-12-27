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
import { TaskSyncDialog, type RequestTaskSync } from '../sync/TaskSyncDialog';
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
  onRequestSync?: RequestTaskSync;
  cloudConnected?: boolean;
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
  cloudConnected,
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
  const [syncOpen, setSyncOpen] = useState(false);
  const [deleteDialogIsOpen, setDeleteDialogIsOpen] = useState(false);
  const [subtasks, setSubtasks] = useState<TaskItemSummaryResponse[]>([]);
  const [subtasksAreLoading, setSubtasksAreLoading] = useState(true);
  const [subtaskError, setSubtaskError] = useState<string | null>(null);
  const onListSubtasksRef = useRef(onListSubtasks);
  const dirty = useRef({ description: false, notes: false, header: false });
  const reportHeader = useCallback((value: boolean) => {
    dirty.current.header = value;
    onUnsavedChangesChange(value || dirty.current.description || dirty.current.notes);
  }, [onUnsavedChangesChange]);
  const reportNotes = useCallback((value: boolean) => {
    dirty.current.notes = value;
    onUnsavedChangesChange(value || dirty.current.description || dirty.current.header);
  }, [onUnsavedChangesChange]);
  useEffect(() => () => onUnsavedChangesChange(false), [onUnsavedChangesChange]);

  const legacyFields = taskItem.template?.fields.filter((field) => field.scope === 'Header' &&
    taskItem.builtInTemplateKind !== 'Basic' &&
    taskItem.fieldValues.some((value) => value.fieldDefinitionId === field.id)) ?? [];

  useEffect(() => {
    onListSubtasksRef.current = onListSubtasks;
  }, [onListSubtasks]);

  const subtaskRequest = useRef(0);
  const loadSubtasks = useCallback(async () => {
    const request = ++subtaskRequest.current;
    setSubtaskError(null);
    try {
      const items = await onListSubtasksRef.current();
      if (request === subtaskRequest.current) setSubtasks(items);
    } catch {
      if (request === subtaskRequest.current) setSubtaskError(t('subtaskCreateFailed'));
    } finally {
      if (request === subtaskRequest.current) setSubtasksAreLoading(false);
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
    <section className="task-detail" aria-label={taskItem.title} style={getTaskCardStyle(taskItem.color)}>
      <header className="task-detail-header focused-header">
        <div className="task-folder-row">
          <button
            className="ink-icon header-back-target"
            aria-label={closeLabel}
            title={closeLabel}
            type="button"
            onClick={() => void onClose()}
          >
            <Icon name="back" />
          </button>
          <nav className="task-detail-breadcrumb" aria-label={t('taskPath')}>
            <button onClick={() => void onOpenBoard()} type="button" title={workspaceName}>
              {workspaceName}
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
            <strong aria-current="page" style={{ borderTopColor: boardColor }} title={taskItem.title}>
              <Icon name="folder" /><span>{taskItem.title}</span>
            </strong>
          </nav>
        </div>
        <TaskHeaderEditor
          onDirty={reportHeader}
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
                onUnsavedChangesChange(value || dirty.current.notes || dirty.current.header);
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
            onInspect={onRequestSync && !locked ? () => setSyncOpen(true) : undefined}
            syncState={taskItem.syncState}
            t={t}
          />
          {syncOpen && onRequestSync && !locked && taskItem.syncState && (
            <TaskSyncDialog
              state={taskItem.syncState}
              taskItemId={taskItem.id}
              title={taskItem.title}
              connected={Boolean(cloudConnected)}
              onSync={onRequestSync}
              onClose={() => setSyncOpen(false)}
              t={t}
            />
          )}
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
            subtaskRequest.current++;
            setSubtasksAreLoading(false);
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
  onDirty,
  children,
  readOnly,
  onUpdateTaskItem,
  projects,
  statusOptions,
  statusColors,
  t,
  taskItem,
}: {
  onDirty: (dirty: boolean) => void;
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
  const category = taskItem.category ?? '';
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

  // Hydrate only on opening a field. Other task updates can arrive mid-edit.
  const cancelTitle = useRef(false);
  const openField = (field: typeof editingField) => {
    if (isSubmitting || (saveState === 'error' && editingField === 'title' && field)) return;
    if (field === 'title') {
      cancelTitle.current = false;
      setTitle(taskItem.title);
    }
    if (field === 'status') setStatus(taskItem.status ?? '');
    if (field === 'followUp') setFollowUpDate(toDateInputValue(taskItem.followUpAt));
    editingFieldRef.current = field;
    setEditingField(field);
    setSaveState('idle');
  };

  const saveChanges = async (field: NonNullable<typeof editingField>, patch: UpdateTaskItemRequest | null) => {
    if (readOnly || isSubmitting || editingFieldRef.current !== field) return;
    if (!patch) {
      openField(null);
      return;
    }
    setSaveState('saving');
    setIsSubmitting(true);
    try {
      await onUpdateTaskItem(patch);
      setSaveState('saved');
      if (editingFieldRef.current === field) setEditingField(null);
    } catch {
      setSaveState('error');
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    onDirty(!readOnly && ((editingField === 'title' && title.trim() !== taskItem.title)
      || (editingField === 'status' && status !== (taskItem.status ?? ''))
      || (editingField === 'followUp' && followUpDate !== toDateInputValue(taskItem.followUpAt))));
  }, [readOnly, editingField, title, status, followUpDate, taskItem.title, taskItem.status, taskItem.followUpAt, onDirty]);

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
              if (cancelTitle.current) return;
              const next = title.trim();
              void saveChanges('title', next && next !== taskItem.title ? { title: next } : null);
            }}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              cancelTitle.current = true;
              setTitle(taskItem.title);
              openField(null);
            }}
            required
            value={title}
          />
        ) : (
          <button
            className="heading-edit-trigger task-heading-trigger"
            onClick={(event) => {
              event.stopPropagation();
              openField('title');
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
            onBlur={() => void saveChanges('status', status === (taskItem.status ?? '') ? null : { status })}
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
              openField('status');
            }}
            type="button"
          >
            {taskItem.status || t('status')}
          </button>
        )}
        {editingField === 'category' ? (
          <CategoryMultiSelect
            disabled={isSubmitting}
            onCancel={() => openField(null)}
            onCommit={(nextCategories) => {
              const nextCategory = joinTaskCategories(nextCategories) ?? '';
              void saveChanges('category', nextCategory === (joinTaskCategories(selectedCategoryNames) ?? '')
                ? null : { category: nextCategory, projectId: getPrimaryProjectIdForCategories(nextCategory, projects) });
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
              openField('category');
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
            onBlur={() => void saveChanges('followUp', followUpDate === toDateInputValue(taskItem.followUpAt)
              ? null : followUpDate ? { followUpAt: new Date(`${followUpDate}T12:00:00`).toISOString() } : { clearFollowUp: true })}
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
              openField('followUp');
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
