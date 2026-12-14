import './WorkspaceHeader.css';
import { type CSSProperties, type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { InlineTextEditor } from '../../components/InlineTextEditor';
import { ColorPickerPopover } from '../../components/ColorPickerPopover';
import { Icon } from '../../components/Icon';
import { ModalFrame } from '../../components/ModalFrame';
import {
  PendingInvitationChip,
  ShareDialog,
  WorkspaceMemberChip,
} from '../sharing/ShareDialog';
import { BoardSyncStatus } from '../sync/BoardSyncStatus';
import { SortMenu } from './SortMenu';
import {
  formatWorkspaceName,
  isOwnerRole,
} from '../../appUtils';
import { type Translate } from '../../localization';
import { boardAccent, colorChoices, mergeColorOptions } from '../../taskUtils';
import type {
  CreateWorkspaceInvitationRequest,
  ProjectResponse,
  SavedViewSort,
  SyncRootResponse,
  UpdateProjectRequest,
  UpdateWorkspaceMemberRequest,
  UpdateWorkspaceRequest,
  WorkspaceInvitationResponse,
  WorkspaceMemberResponse,
  WorkspaceMembershipRole,
  WorkspaceResponse,
} from '../../types';

interface WorkspaceHeaderProps {
  archiveModeIsActive: boolean;
  canManageWorkspaceMetadata: boolean;
  canManageSharing: boolean;
  canSyncWorkspace: boolean;
  colorOptions: string[];
  invitations: WorkspaceInvitationResponse[];
  members: WorkspaceMemberResponse[];
  onCreateProject: (name: string, color?: string | null) => Promise<void>;
  onChangeSort: (sort: SavedViewSort) => void;
  onCreateWorkspaceInvitation: (
    requestBody: CreateWorkspaceInvitationRequest,
  ) => Promise<WorkspaceInvitationResponse>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onRemoveWorkspaceMember: (userId: string) => Promise<void>;
  onRevokeWorkspaceInvitation: (id: string) => Promise<void>;
  onSelectProjectFilter: (projectId: string) => void;
  onOpenCloudSync: () => void;
  onUpdateProject: (id: string, requestBody: UpdateProjectRequest) => Promise<void>;
  onUpdateWorkspace: (requestBody: UpdateWorkspaceRequest) => Promise<void>;
  onUpdateWorkspaceMemberRole: (
    userId: string,
    requestBody: UpdateWorkspaceMemberRequest,
  ) => Promise<WorkspaceMemberResponse>;
  projects: ProjectResponse[];
  selectedProjectIds: string[];
  sort: SavedViewSort;
  syncRoot: SyncRootResponse | null;
  t: Translate;
  workspace: WorkspaceResponse | null;
}

export function WorkspaceHeader({
  archiveModeIsActive,
  canManageWorkspaceMetadata,
  canManageSharing,
  canSyncWorkspace,
  colorOptions,
  invitations,
  members,
  onCreateProject,
  onChangeSort,
  onCreateWorkspaceInvitation,
  onDeleteProject,
  onRemoveWorkspaceMember,
  onOpenCloudSync,
  onRevokeWorkspaceInvitation,
  onSelectProjectFilter,
  onUpdateProject,
  onUpdateWorkspace,
  onUpdateWorkspaceMemberRole,
  projects,
  selectedProjectIds,
  sort,
  syncRoot,
  t,
  workspace,
}: WorkspaceHeaderProps) {
  const cancelName = useRef(false);
  const [workspaceNameIsEditing, setWorkspaceNameIsEditing] = useState(false);
  const [workspaceName, setWorkspaceName] = useState(workspace?.name ?? '');
  const [workspaceColor, setWorkspaceColor] = useState(workspace?.color ?? '');
  const [categoryDraft, setCategoryDraft] = useState<{ id: string | null; name: string; color: string } | null>(null);
  const paletteId = useId();
  const [projectIsSubmitting, setProjectIsSubmitting] = useState(false);
  const [inviteIsOpen, setInviteIsOpen] = useState(false);
  const [focusedMemberId, setFocusedMemberId] = useState<string | null>(null);
  const [pendingRemoveMemberId, setPendingRemoveMemberId] = useState<string | null>(null);
  const [pendingDeleteProject, setPendingDeleteProject] = useState<ProjectResponse | null>(null);
  const pendingInvitations = invitations.filter(
    (invitation) => !invitation.acceptedAt && !invitation.revokedAt,
  );

  useEffect(() => {
    setWorkspaceName(workspace?.name ?? '');
    setWorkspaceColor(workspace?.color ?? '');
    setWorkspaceNameIsEditing(false);
  }, [workspace?.id, workspace?.name, workspace?.color]);

  useEffect(() => {
    setCategoryDraft(null);
    setPendingDeleteProject(null);
  }, [workspace?.id]);

  useEffect(() => {
    if (!canManageWorkspaceMetadata) {
      setWorkspaceNameIsEditing(false);
      setCategoryDraft(null);
      setPendingDeleteProject(null);
    }
  }, [canManageWorkspaceMetadata]);

  const cancelWorkspaceEditing = () => {
    setWorkspaceNameIsEditing(false);
    setWorkspaceName(workspace?.name ?? '');
  };

  const saveWorkspaceName = async () => {
    const trimmedName = workspaceName.trim();
    if (!trimmedName) {
      cancelWorkspaceEditing();
      return;
    }

    if (trimmedName === workspace?.name) {
      setWorkspaceNameIsEditing(false);
      return;
    }

    await onUpdateWorkspace({
      name: trimmedName,
      color: workspace?.color ?? null,
    });
    setWorkspaceNameIsEditing(false);
  };

  const saveCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = categoryDraft?.name.trim();
    if (!categoryDraft || !name || projectIsSubmitting) return;

    setProjectIsSubmitting(true);
    try {
      if (categoryDraft.id) {
        await onUpdateProject(categoryDraft.id, { name, color: categoryDraft.color || null });
      } else {
        await onCreateProject(name, categoryDraft.color || null);
      }
      setCategoryDraft(null);
    } catch {
      // The parent displays the error toast. Keep the draft available for retry.
    } finally {
      setProjectIsSubmitting(false);
    }
  };

  const boardTitle = workspace ? formatWorkspaceName(workspace.name, t) : 'DumpTether';

  return (
    <>
      <header
        className="workspace-header wall-heading"
        style={{ '--workspace-color': workspace ? boardAccent(workspace.id, workspace.color) : 'var(--dt-blue)' } as CSSProperties}
      >
        <div className="wall-heading-main">
          <div className="workspace-title-row wall-heading-title">
            {workspaceNameIsEditing ? (
              <InlineTextEditor
                singleLine
                aria-label={t('editBoard')}
                autoFocus
                className="inline-heading-input"
                onBlur={() => { if (!cancelName.current) void saveWorkspaceName(); }}
                onChange={(event) => setWorkspaceName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    cancelName.current = true;
                    cancelWorkspaceEditing();
                  }
                }}
                required
                value={workspaceName}
              />
            ) : (
              <h1 id="task-board-title">
                {canManageWorkspaceMetadata ? (
                  <button
                    className="heading-edit-trigger"
                    onClick={() => { cancelName.current = false; setWorkspaceNameIsEditing(true); }}
                    title={t('editBoard')}
                    type="button"
                  >
                    {boardTitle}
                  </button>
                ) : boardTitle}
              </h1>
            )}
            {canManageWorkspaceMetadata && workspace ? (
              <ColorPickerPopover
                color={workspaceColor}
                colorOptions={colorOptions}
                label={t('boardColor')}
                onChange={async (color) => {
                  setWorkspaceColor(color);
                  await onUpdateWorkspace({
                    name: workspace.name,
                    color: color || null,
                  });
                }}
                t={t}
              />
            ) : null}
          </div>
          {archiveModeIsActive && (
            <span className="wall-archive-label"><Icon name="archive" />{t('archive')}</span>
          )}
        </div>
        <div className="wall-heading-actions">
          <div className="wall-heading-sharing">
            <div className="member-chip-strip" aria-label={t('members')}>
              {members.slice(0, 3).map((member) => (
                <WorkspaceMemberChip
                  isConfirming={pendingRemoveMemberId === member.userId}
                  key={member.userId}
                  member={member}
                  onCancelRemove={() => setPendingRemoveMemberId(null)}
                  onConfirmRemove={async () => {
                    await onRemoveWorkspaceMember(member.userId);
                    setPendingRemoveMemberId(null);
                  }}
                  onOpenManage={() => {
                    if (canManageSharing && !isOwnerRole(member.role)) {
                      setFocusedMemberId(member.userId);
                      setInviteIsOpen(true);
                    }
                  }}
                  onRequestRemove={() => setPendingRemoveMemberId(member.userId)}
                  t={t}
                />
              ))}
              {members.length > 3 ? (
                <span className="member-chip">+{members.length - 3}</span>
              ) : null}
              {canManageSharing && pendingInvitations.length > 0
                ? pendingInvitations.slice(0, 2).map((invitation) => (
                    <PendingInvitationChip
                      invitation={invitation}
                      key={invitation.id}
                      onRevoke={() => onRevokeWorkspaceInvitation(invitation.id)}
                      t={t}
                    />
                  ))
                : null}
              {canManageSharing && pendingInvitations.length > 2 ? (
                <span className="member-chip member-chip-muted">
                  +{pendingInvitations.length - 2} {t('pendingInvites')}
                </span>
              ) : null}
            </div>
            {canManageSharing ? (
              <button
                className="wall-invite-button"
                onClick={() => {
                  setFocusedMemberId(null);
                  setInviteIsOpen((isOpen) => !isOpen);
                }}
                title={t('inviteMember')}
                type="button"
              >
                <Icon name="userPlus" />
                <span>{t('inviteMember')}</span>
              </button>
            ) : null}
          </div>
          <SortMenu onChange={onChangeSort} sort={sort} t={t} />
        </div>
        <div className="project-tag-strip" aria-label={t('projectTags')}>
          <button
            className="project-tag"
            aria-pressed={selectedProjectIds.length === 0}
            onClick={() => onSelectProjectFilter('')}
            type="button"
          >
            {t('allProjects')}
          </button>
          {projects.map((project) => (
            <span className="project-tag-wrap" key={project.id}>
              <button
                className="project-tag"
                aria-pressed={selectedProjectIds.includes(project.id)}
                onClick={() => onSelectProjectFilter(project.id)}
                title={project.name}
                type="button"
              >
                <span className="wall-category-swatch" style={{ backgroundColor: project.color || undefined }} aria-hidden="true" />
                <span>{project.name}</span>
              </button>
              {canManageWorkspaceMetadata && (
                <button
                  className="tiny-icon-button project-tag-edit"
                  aria-expanded={categoryDraft?.id === project.id}
                  disabled={projectIsSubmitting}
                  aria-label={`${t('editProject')} · ${project.name}`}
                  onClick={() => {
                    setCategoryDraft(categoryDraft?.id === project.id ? null : {
                      id: project.id, name: project.name, color: project.color ?? '',
                    });
                  }}
                  title={t('editProject')}
                  type="button"
                >
                  <Icon name="edit" />
                </button>
              )}
            </span>
          ))}
          {canManageWorkspaceMetadata && (
            <button
              className="project-tag project-tag-add"
              aria-expanded={categoryDraft?.id === null}
              disabled={projectIsSubmitting}
              onClick={() => setCategoryDraft(categoryDraft?.id === null ? null : { id: null, name: '', color: '' })}
              type="button"
            >
              <Icon name="plus" />
              <span>{t('newProjectTag')}</span>
            </button>
          )}
        </div>
        {canSyncWorkspace ? (
          <div className="workspace-sync-actions">
            <BoardSyncStatus syncRoot={syncRoot} t={t} />
            <button
              className="sync-board-button"
              onClick={onOpenCloudSync}
              title={t('syncBoard')}
              type="button"
            >
              <Icon name="cloud" />
              <span>{t('syncBoard')}</span>
            </button>
          </div>
        ) : null}
        {canManageWorkspaceMetadata && categoryDraft && (
          <form
            className="project-tag-editor"
            key={categoryDraft.id ?? 'create-category'}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !projectIsSubmitting) {
                event.stopPropagation();
                setCategoryDraft(null);
              }
            }}
            onSubmit={(event) => void saveCategory(event)}
          >
            <input
              aria-label={t(categoryDraft.id ? 'editProject' : 'newProjectTag')}
              autoFocus
              className="category-name-input"
              disabled={projectIsSubmitting}
              onChange={(event) => setCategoryDraft({ ...categoryDraft, name: event.target.value })}
              placeholder={t('newProjectTag')}
              required
              type="text"
              value={categoryDraft.name}
            />
            <div className="category-color-controls">
              <label className="category-color-label">
                <span>{t('color')}</span>
                <input
                  aria-label={t('color')}
                  className="category-color-input"
                  disabled={projectIsSubmitting}
                  list={paletteId}
                  onChange={(event) => setCategoryDraft({ ...categoryDraft, color: event.target.value.toUpperCase() })}
                  type="color"
                  value={categoryDraft.color || '#FFFFFF'}
                />
              </label>
              <datalist id={paletteId}>
                {mergeColorOptions(colorOptions, colorChoices, [categoryDraft.color]).map((color) => (
                  <option key={color} value={color} />
                ))}
              </datalist>
              <button
                aria-label={t('clearColor')}
                disabled={!categoryDraft.color || projectIsSubmitting}
                onClick={() => setCategoryDraft({ ...categoryDraft, color: '' })}
                title={t('clearColor')}
                type="button"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="category-editor-actions">
              <button className="category-save" disabled={!categoryDraft.name.trim() || projectIsSubmitting} type="submit">
                {t(projectIsSubmitting ? 'saving' : 'save')}
              </button>
              <button disabled={projectIsSubmitting} onClick={() => setCategoryDraft(null)} type="button">
                {t('cancel')}
              </button>
              {categoryDraft.id && (
                <button className="category-delete" disabled={projectIsSubmitting}
                  onClick={() => setPendingDeleteProject(projects.find((project) => project.id === categoryDraft.id) ?? null)}
                  title={t('deleteCategoryNow')} type="button">
                  <Icon name="trash" /><span className="sr-only">{t('deleteCategoryNow')}</span>
                </button>
              )}
            </div>
          </form>
        )}
      </header>
      {inviteIsOpen ? (
        <ShareDialog
          existingTaskShares={[]}
          focusedWorkspaceMemberId={focusedMemberId}
          onClose={() => setInviteIsOpen(false)}
          onCreate={async (email, role) => {
            const created = await onCreateWorkspaceInvitation({
              email,
              role: role as WorkspaceMembershipRole,
            });
            return {
              expiresAt: created.expiresAt,
              token: created.token ?? '',
            };
          }}
          onRemoveWorkspaceMember={onRemoveWorkspaceMember}
          onRevokeTaskShare={undefined}
          onRevokeWorkspaceInvitation={onRevokeWorkspaceInvitation}
          onUpdateWorkspaceMemberRole={onUpdateWorkspaceMemberRole}
          pendingInvitations={pendingInvitations}
          roleMode="workspace"
          t={t}
          title={workspace ? formatWorkspaceName(workspace.name, t) : t('workspaces')}
          workspaceMembers={members}
        />
      ) : null}

      {pendingDeleteProject ? (
        <DeleteProjectDialog
          onClose={() => setPendingDeleteProject(null)}
          onDelete={async () => {
            await onDeleteProject(pendingDeleteProject.id);
            if (selectedProjectIds.includes(pendingDeleteProject.id)) {
              onSelectProjectFilter('');
            }
            setCategoryDraft(null);
            setPendingDeleteProject(null);
          }}
          project={pendingDeleteProject}
          t={t}
        />
      ) : null}
    </>
  );
}

function DeleteProjectDialog({
  onClose,
  onDelete,
  project,
  t,
}: {
  onClose: () => void;
  onDelete: () => Promise<void>;
  project: ProjectResponse;
  t: Translate;
}) {
  const [isDeleting, setIsDeleting] = useState(false);

  return (
    <ModalFrame onClose={onClose}>
      <section
        aria-labelledby="delete-project-title"
        aria-modal="true"
        className="delete-workspace-dialog"
        role="dialog"
      >
        <div className="dialog-header">
          <div>
            <p className="detail-kicker">{t('deleteProjectTag')}</p>
            <h2 id="delete-project-title">{project.name}</h2>
          </div>
          <button className="icon-button" disabled={isDeleting} onClick={onClose} type="button">
            <Icon name="close" />
            <span className="sr-only">{t('close')}</span>
          </button>
        </div>
        <p>{t('deleteCategoryWarning')}</p>
        <div className="dialog-actions">
          <button className="ghost-button" disabled={isDeleting} onClick={onClose} type="button">
            {t('cancel')}
          </button>
          <button
            className="danger-action"
            disabled={isDeleting}
            onClick={async () => {
              setIsDeleting(true);
              try {
                await onDelete();
              } finally {
                setIsDeleting(false);
              }
            }}
            type="button"
          >
            <Icon name="trash" />
            {t('deleteCategoryNow')}
          </button>
        </div>
      </section>
    </ModalFrame>
  );
}
