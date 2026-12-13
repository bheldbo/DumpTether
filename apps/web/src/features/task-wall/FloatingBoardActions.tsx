import { useEffect, useRef, useState } from 'react';
import { ColorOptionPicker } from '../../components/ColorOptionPicker';
import { Icon } from '../../components/Icon';
import { formatWorkspaceName, isTextEditingTarget } from '../../appUtils';
import { type Translate } from '../../localization';
import type {
  ProjectResponse,
  UpdateTaskItemRequest,
  WorkspaceResponse,
} from '../../types';

interface FloatingBoardActionsProps {
  archiveModeIsActive: boolean;
  canCreateTask: boolean;
  canManageSharing: boolean;
  canPermanentlyDelete: boolean;
  colorOptions: string[];
  editModeIsEnabled: boolean;
  onBatchUpdate: (requestBody: UpdateTaskItemRequest) => Promise<void>;
  onCopyTaskItemsToWorkspace: (workspaceId: string) => Promise<void>;
  onOpenCreateTask: () => void;
  onOpenBatchArchive: () => void;
  onOpenBatchReopen: () => void;
  onOpenBatchPermanentDelete: () => void;
  onOpenBatchShare: () => void;
  onToggleEditMode: () => void;
  projects: ProjectResponse[];
  selectedTaskCount: number;
  statusOptions: string[];
  taskCount: number;
  t: Translate;
  workspaces: WorkspaceResponse[];
}

export function FloatingBoardActions({
  archiveModeIsActive,
  canCreateTask,
  canManageSharing,
  canPermanentlyDelete,
  colorOptions,
  editModeIsEnabled,
  onBatchUpdate,
  onCopyTaskItemsToWorkspace,
  onOpenCreateTask,
  onOpenBatchArchive,
  onOpenBatchReopen,
  onOpenBatchPermanentDelete,
  onOpenBatchShare,
  onToggleEditMode,
  projects,
  selectedTaskCount,
  statusOptions,
  taskCount,
  t,
  workspaces,
}: FloatingBoardActionsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const openActions = () => {
      setIsOpen(true);
    };

    window.addEventListener('dumptether:open-actions', openActions);

    return () => window.removeEventListener('dumptether:open-actions', openActions);
  }, []);

  useEffect(() => {
    if (!isOpen && !editModeIsEnabled) {
      return undefined;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !actionsRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing ||
          isTextEditingTarget(event.target) ||
          document.querySelector('[aria-modal="true"], .dialog-backdrop, .sort-menu-options, .color-popover-panel')) return;
      if (isOpen) {
        setIsOpen(false);
        toggleRef.current?.focus();
      } else if (editModeIsEnabled) {
        onToggleEditMode();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [editModeIsEnabled, isOpen, onToggleEditMode]);

  useEffect(() => {
    setIsOpen(false);
  }, [editModeIsEnabled]);

  const closeSelectionMode = () => {
    setIsOpen(false);
    onToggleEditMode();
  };

  return (
    <div
      className="floating-action-layer"
      data-edit-mode={editModeIsEnabled}
      ref={actionsRef}
    >
      {editModeIsEnabled && (!archiveModeIsActive || canPermanentlyDelete) ? (
        <button
          className="floating-selection-primary"
          data-danger={archiveModeIsActive}
          disabled={selectedTaskCount === 0}
          onClick={() => {
            setIsOpen(false);
            if (archiveModeIsActive) {
              onOpenBatchPermanentDelete();
            } else {
              onOpenBatchArchive();
            }
          }}
          title={archiveModeIsActive ? t('deletePermanently') : t('archiveSelected')}
          type="button"
        >
          <Icon name={archiveModeIsActive ? 'trash' : 'archive'} />
          <span className="sr-only">
            {archiveModeIsActive ? t('deletePermanently') : t('archiveSelected')}
          </span>
        </button>
      ) : null}
      <div className="floating-board-actions" data-edit-mode={editModeIsEnabled}>
        {editModeIsEnabled ? (
          <button
            className="floating-selection-exit"
            onClick={closeSelectionMode}
            title={t('cancel')}
            type="button"
          >
            <Icon name="close" />
            <span aria-live="polite">{selectedTaskCount} {t('selectedTasks')}</span>
            <span className="sr-only">{t('cancel')}</span>
          </button>
        ) : null}
        <button
          ref={toggleRef}
          aria-expanded={isOpen}
          aria-label={isOpen ? t('close') : editModeIsEnabled ? t('selectionActions') : archiveModeIsActive ? t('archiveActions') : t('newTask')}
          className="quick-create-fab"
          data-active={isOpen}
          onClick={() => setIsOpen((open) => !open)}
          title={editModeIsEnabled
            ? `${selectedTaskCount} ${t('selectedTasks')}`
            : archiveModeIsActive ? t('archiveActions') : t('newTask')}
          type="button"
        >
          <Icon name={editModeIsEnabled ? 'menu' : isOpen ? 'close' : 'plus'} />
          <span>{editModeIsEnabled
            ? `${selectedTaskCount} ${t('selectedTasks')}`
            : archiveModeIsActive ? t('archiveActions') : t('newTask')}</span>
        </button>

        {isOpen ? (
          <div className="quick-action-menu">
            {canCreateTask && !editModeIsEnabled ? (
              <button
                onClick={() => {
                  setIsOpen(false);
                  onOpenCreateTask();
                }}
                type="button"
              >
                <Icon name="plus" />
                <span>{t('addTask')}</span>
                <kbd>Alt+N</kbd>
              </button>
            ) : null}
            {editModeIsEnabled ? (
              <>
                <span className="quick-action-menu-label">
                  {selectedTaskCount} {t('selectedTasks')}
                </span>
                {archiveModeIsActive ? (
                  <button
                    disabled={selectedTaskCount === 0}
                    onClick={() => {
                      onOpenBatchReopen();
                      setIsOpen(false);
                    }}
                    type="button"
                  >
                    <Icon name="undo" />
                    <span>{t('unarchiveSelected')}</span>
                  </button>
                ) : null}
                {canManageSharing && !archiveModeIsActive ? (
                  <button
                    disabled={selectedTaskCount === 0}
                    onClick={() => {
                      onOpenBatchShare();
                      setIsOpen(false);
                    }}
                    type="button"
                  >
                    <Icon name="users" />
                    <span>{t('shareSelected')}</span>
                  </button>
                ) : null}
                <div className="batch-action-grid" aria-label={`${selectedTaskCount} ${t('selectedTasks')}`}>
                  <select
                    aria-label={t('copyToBoard')}
                    disabled={selectedTaskCount === 0 || workspaces.length === 0}
                    onChange={(event) => {
                      if (event.target.value) {
                        void onCopyTaskItemsToWorkspace(event.target.value);
                        setIsOpen(false);
                      }
                    }}
                    value=""
                  >
                    <option value="">{t('copyToBoard')}</option>
                    {workspaces.map((workspace) => (
                      <option key={workspace.id} value={workspace.id}>
                        {formatWorkspaceName(workspace.name, t)}
                      </option>
                    ))}
                  </select>
                  {!archiveModeIsActive ? (
                    <>
                      <select
                        aria-label={t('changeStatus')}
                        disabled={selectedTaskCount === 0}
                        onChange={(event) => {
                          if (event.target.value) {
                            void onBatchUpdate({ status: event.target.value });
                            setIsOpen(false);
                          }
                        }}
                        value=""
                      >
                        <option value="">{t('changeStatus')}</option>
                        {statusOptions.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={t('changeCategory')}
                        disabled={selectedTaskCount === 0}
                        onChange={(event) => {
                          const project = projects.find((candidate) => candidate.id === event.target.value);
                          if (project) {
                            void onBatchUpdate({
                              projectId: project.id,
                              category: project.name,
                            });
                            setIsOpen(false);
                          }
                        }}
                        value=""
                      >
                        <option value="">{t('changeCategory')}</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                      <ColorOptionPicker
                        emptyLabel={t('noTaskColors')}
                        label={t('changeColor')}
                        onChange={(color) => {
                          void onBatchUpdate({ color: color || null });
                          setIsOpen(false);
                        }}
                        options={colorOptions}
                        value=""
                        zeroLabel={t('changeColor')}
                      />
                      <input
                        aria-label={t('changeDueDate')}
                        disabled={selectedTaskCount === 0}
                        onChange={(event) => {
                          const followUpAt = event.target.value
                            ? new Date(`${event.target.value}T12:00:00`).toISOString()
                            : null;
                          void onBatchUpdate({ followUpAt });
                          setIsOpen(false);
                        }}
                        type="date"
                      />
                    </>
                  ) : null}
                </div>
              </>
            ) : (
              taskCount > 0 ? (
                <button
                  onClick={() => {
                    onToggleEditMode();
                    setIsOpen(false);
                  }}
                  type="button"
                >
                  <Icon name="check" />
                  <span>{t('selectTasksForAction')}</span>
                  <kbd>Alt+X</kbd>
                </button>
              ) : null
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
