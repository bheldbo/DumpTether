import {
  type FormEvent,
  type MouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { drawerQuery } from '../../appTypes';
import { Icon } from '../../components/Icon';
import { DeleteWorkspaceDialog } from '../../components/DeleteWorkspaceDialog';
import type {
  ConnectionStatus,
  WorkspaceMode,
} from '../../appTypes';
import {
  formatDateTime,
  formatRelativeDate,
  formatWorkspaceName,
  getViewIcon,
  isOwnerRole,
  isSystemAllTasksWorkspace,
  isTaskShareWorkspace,
} from '../../appUtils';
import type { Language, Translate } from '../../localization';
import { getSidebarStyle } from '../../taskUtils';
import type {
  CurrentUserResponse,
  SavedViewResponse,
  SyncRootResponse,
  UpdateWorkspaceRequest,
  WorkspaceResponse,
} from '../../types';

export function Sidebar({
  accountNotificationCount,
  connectionStatus,
  counts,
  currentUser,
  currentViewId,
  lastPingedAt,
  language,
  localDesktopSessionIsActive,
  mode,
  onCreateWorkspace,
  onDeleteWorkspace,
  onLeaveWorkspaceAccess,
  onOpenAccount,
  onOpenSettings,
  onOpenTour,
  onRefresh,
  onResizeStart,
  onSelectWorkspace,
  onSelectView,
  onToggleSidebar,
  onUpdateWorkspace,
  savedViews,
  sidebarIsCollapsed,
  t,
  temporarySessionIsActive,
  syncRoots,
  workspaceAccessIsEnabled,
  workspace,
  workspaces,
}: {
  accountNotificationCount: number;
  connectionStatus: ConnectionStatus;
  counts: Record<string, number>;
  currentUser: CurrentUserResponse | null;
  currentViewId: string | null;
  lastPingedAt: string | null;
  language: Language;
  localDesktopSessionIsActive: boolean;
  mode: WorkspaceMode;
  onCreateWorkspace: (name: string) => Promise<void>;
  onDeleteWorkspace: (workspaceId: string) => Promise<void>;
  onLeaveWorkspaceAccess: (workspaceId: string) => Promise<void>;
  onOpenAccount: () => void;
  onOpenSettings: () => void;
  onOpenTour: () => void;
  onRefresh: () => void;
  onResizeStart: (event: MouseEvent<HTMLButtonElement>) => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectView: (viewId: string) => void;
  onToggleSidebar: () => void;
  onUpdateWorkspace: (
    workspaceId: string,
    requestBody: UpdateWorkspaceRequest,
  ) => Promise<void>;
  savedViews: SavedViewResponse[];
  sidebarIsCollapsed: boolean;
  t: Translate;
  temporarySessionIsActive: boolean;
  syncRoots: SyncRootResponse[];
  workspaceAccessIsEnabled: boolean;
  workspace: WorkspaceResponse | null;
  workspaces: WorkspaceResponse[];
}) {
  const [workspaceDraft, setWorkspaceDraft] = useState('');
  const [workspaceCreateIsOpen, setWorkspaceCreateIsOpen] = useState(false);
  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | null>(null);
  const [editingWorkspaceName, setEditingWorkspaceName] = useState('');
  const [pendingDeleteWorkspace, setPendingDeleteWorkspace] =
    useState<WorkspaceResponse | null>(null);
  const [pendingWorkspaceLeaveId, setPendingWorkspaceLeaveId] = useState<string | null>(null);
  const [workspaceIsSubmitting, setWorkspaceIsSubmitting] = useState(false);
  const workspaceCreateFormRef = useRef<HTMLFormElement>(null);
  const workspaceInputRef = useRef<HTMLInputElement>(null);
  const workspaceCreateToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const onToggleSidebarRef = useRef(onToggleSidebar);
  const workspaceMembershipsById = useMemo(
    () => new Map(currentUser?.workspaces.map((workspaceItem) => [workspaceItem.id, workspaceItem]) ?? []),
    [currentUser],
  );
  const visibleSavedViews = useMemo(
    () => savedViews.filter((view) => ['all tasks', 'overview', 'archive'].includes(view.name.toLowerCase())),
    [savedViews],
  );

  useEffect(() => {
    if (!workspaceAccessIsEnabled) {
      setWorkspaceCreateIsOpen(false);
      setWorkspaceDraft('');
      setEditingWorkspaceId(null);
      setEditingWorkspaceName('');
    }
  }, [workspaceAccessIsEnabled]);

  useEffect(() => {
    if (workspaceCreateIsOpen) {
      workspaceInputRef.current?.focus();
    }
  }, [workspaceCreateIsOpen]);

  useEffect(() => {
    const openWorkspaceCreate = () => {
      if (sidebarIsCollapsed) {
        onToggleSidebarRef.current();
      }
      setWorkspaceCreateIsOpen(true);
      window.requestAnimationFrame(() => workspaceInputRef.current?.focus());
    };

    window.addEventListener('dumptether:open-board-create', openWorkspaceCreate);
    return () => window.removeEventListener('dumptether:open-board-create', openWorkspaceCreate);
  }, [sidebarIsCollapsed]);

  useEffect(() => {
    if (!workspaceCreateIsOpen) {
      return undefined;
    }

    const closeWorkspaceCreate = () => {
      setWorkspaceCreateIsOpen(false);
      setWorkspaceDraft('');
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) {
        return;
      }

      if (
        workspaceCreateFormRef.current?.contains(target) ||
        workspaceCreateToggleRef.current?.contains(target)
      ) {
        return;
      }

      closeWorkspaceCreate();
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeWorkspaceCreate();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [workspaceCreateIsOpen]);

  useEffect(() => {
    onToggleSidebarRef.current = onToggleSidebar;
  }, [onToggleSidebar]);

  useEffect(() => {
    if (
      sidebarIsCollapsed ||
      !window.matchMedia(drawerQuery).matches
    ) {
      return undefined;
    }

    const previouslyFocusedElement = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousBodyOverflow = document.body.style.overflow;
    const focusableSelector = [
      'button:not([disabled])',
      'a[href]',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');

    document.body.style.overflow = 'hidden';
    sidebarRef.current?.querySelector<HTMLElement>('.sidebar-toggle')?.focus();

    const handleDrawerKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (workspaceCreateFormRef.current) return;
        if (event.defaultPrevented || document.querySelector('.dialog-backdrop')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        onToggleSidebarRef.current();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const focusableElements = Array.from(
        sidebarRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? [],
      ).filter((element) => element.offsetParent !== null);
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (!firstElement || !lastElement) {
        return;
      }

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    window.addEventListener('keydown', handleDrawerKeyDown);

    return () => {
      window.removeEventListener('keydown', handleDrawerKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      previouslyFocusedElement?.focus();
    };
  }, [sidebarIsCollapsed]);

  useEffect(() => {
    if (sidebarIsCollapsed) {
      setEditingWorkspaceId(null);
      setWorkspaceCreateIsOpen(false);
      setPendingWorkspaceLeaveId(null);
    }
  }, [sidebarIsCollapsed]);

  const displayedConnectionState = localDesktopSessionIsActive ? 'local' : connectionStatus;
  const displayedConnectionLabel = localDesktopSessionIsActive
    ? t('localDesktopModeShort')
    : connectionStatus === 'online'
      ? t('online')
      : t('offline');
  const connectionTitle = `${
    localDesktopSessionIsActive
      ? t('localDesktopModePersistent')
      : connectionStatus === 'online'
        ? t('backendOnline')
        : t('backendOffline')
  }${lastPingedAt ? ` - ${t('lastPinged')}: ${formatDateTime(lastPingedAt)}` : ''}`;

  const handleBrandClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!window.matchMedia(drawerQuery).matches) {
      return;
    }

    if (
      event.target instanceof Element &&
      event.target.closest('button, a, input, select, textarea')
    ) {
      return;
    }

    onToggleSidebar();
  };

  const closeMobileSidebar = () => {
    if (
      !sidebarIsCollapsed &&
      window.matchMedia(drawerQuery).matches
    ) {
      onToggleSidebar();
    }
  };

  const submitWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (workspaceIsSubmitting) {
      return;
    }

    const trimmedName = workspaceDraft.trim();

    if (!trimmedName) {
      return;
    }

    setWorkspaceIsSubmitting(true);
    try {
      await onCreateWorkspace(trimmedName);
      setWorkspaceDraft('');
      setWorkspaceCreateIsOpen(false);
      closeMobileSidebar();
    } finally {
      setWorkspaceIsSubmitting(false);
    }
  };

  const startWorkspaceEdit = (workspaceItem: WorkspaceResponse) => {
    setEditingWorkspaceId(workspaceItem.id);
    setEditingWorkspaceName(workspaceItem.name);
    setPendingWorkspaceLeaveId(null);
  };

  const cancelWorkspaceEdit = () => {
    setEditingWorkspaceId(null);
    setEditingWorkspaceName('');
  };

  const submitWorkspaceEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmedName = editingWorkspaceName.trim();
    if (!editingWorkspaceId || !trimmedName) {
      return;
    }

    await onUpdateWorkspace(editingWorkspaceId, { name: trimmedName });
    cancelWorkspaceEdit();
  };

  return (
    <>
      <aside
        aria-modal={!sidebarIsCollapsed && window.matchMedia(drawerQuery).matches
          ? true
          : undefined}
        className="sidebar"
        aria-label={t('navigationLabel')}
        ref={sidebarRef}
        role={!sidebarIsCollapsed && window.matchMedia(drawerQuery).matches
          ? 'dialog'
          : undefined}
      >
        <div className="brand" onClick={handleBrandClick}>
          <button
            aria-label={sidebarIsCollapsed ? t('expandSidebar') : t('collapseSidebar')}
            className="brand-mark"
            onClick={onToggleSidebar}
            title={sidebarIsCollapsed ? t('expandSidebar') : t('collapseSidebar')}
            type="button"
          >
            <img alt="" aria-hidden="true" src="/assets/dumptether-mark.png" />
          </button>
          <div className="brand-copy">
            <p className="brand-name">DumpTether</p>
          </div>
          <span
            className="mobile-connection-dot"
            data-state={displayedConnectionState}
            title={connectionTitle}
          />
          <button
            aria-label={sidebarIsCollapsed ? t('expandSidebar') : t('collapseSidebar')}
            aria-expanded={!sidebarIsCollapsed}
            className="icon-button sidebar-toggle"
            onClick={onToggleSidebar}
            title={sidebarIsCollapsed ? t('expandSidebar') : t('collapseSidebar')}
            type="button"
          >
            <Icon name="panel" />
            <Icon name={sidebarIsCollapsed ? 'menu' : 'close'} />
          </button>
        </div>
        {!sidebarIsCollapsed ? (
          <button
            aria-label={t('resizeSidebar')}
            className="sidebar-resizer"
            tabIndex={-1}
            onMouseDown={onResizeStart}
            type="button"
          />
        ) : null}

        {workspaces.filter(isSystemAllTasksWorkspace).map((item) => (
          <button
            key={item.id}
            type="button"
            className="nav-item sidebar-overview"
            title={t('overview')}
            aria-label={t('overview')}
            aria-current={workspace?.id === item.id ? 'page' : undefined}
            disabled={!workspaceAccessIsEnabled}
            onClick={() => { onSelectWorkspace(item.id); closeMobileSidebar(); }}
          >
            <Icon name="list" />
            <span className="nav-label">{t('overview')}</span>
          </button>
        ))}

        <div className="sidebar-section-label">
          <span>{t('workspaces')}</span>
          <button
            className="tiny-icon-button"
            disabled={!workspaceAccessIsEnabled}
            onClick={() => setWorkspaceCreateIsOpen((isOpen) => !isOpen)}
            ref={workspaceCreateToggleRef}
            title={t('newWorkspace')}
            type="button"
          >
            <Icon name="plus" />
          </button>
        </div>

        <nav className="view-nav workspace-nav" aria-label={t('workspaces')}>
          {workspaceCreateIsOpen ? (
            <form
              className="sidebar-inline-form"
              onSubmit={submitWorkspace}
              ref={workspaceCreateFormRef}
            >
              <input
                aria-label={t('newWorkspace')}
                autoFocus
                enterKeyHint="done"
                onChange={(event) => setWorkspaceDraft(event.target.value)}
                placeholder={t('newWorkspace')}
                ref={workspaceInputRef}
                type="text"
                value={workspaceDraft}
              />
              <button
                className="icon-button"
                disabled={!workspaceDraft.trim() || workspaceIsSubmitting}
                title={t('newWorkspace')}
                type="submit"
              >
                <Icon name="check" />
              </button>
              <button
                className="icon-button"
                onClick={() => {
                  setWorkspaceDraft('');
                  setWorkspaceCreateIsOpen(false);
                }}
                title={t('cancel')}
                type="button"
              >
                <Icon name="close" />
              </button>
            </form>
          ) : null}
          {workspaces.filter((item) => !isSystemAllTasksWorkspace(item)).map((candidate) => {
            const syncRoot = syncRoots.find((root) => root.localWorkspaceId === candidate.id);
            const isCloudImported = syncRoot?.origin === 'CloudImported' ||
              syncRoot?.origin === 2;
            const isSharedOnly = isTaskShareWorkspace(candidate) ||
              syncRoot?.remoteAccessKind === 'TaskShare';
            const membership = workspaceMembershipsById.get(candidate.id);
            const effectiveRole = isCloudImported
              ? syncRoot?.remoteRole
              : membership?.role;
            const isOwner = effectiveRole ? isOwnerRole(effectiveRole) : false;
            const isSharedMembership = Boolean(membership && !isOwnerRole(membership.role));
            const canDelete = Boolean(
              workspaceAccessIsEnabled &&
              !isCloudImported &&
              membership &&
              isOwnerRole(membership.role) &&
              !isSharedOnly,
            );
            const canEdit = Boolean(
              workspaceAccessIsEnabled &&
              isOwner &&
              !isSharedOnly,
            );
            const canLeave = workspaceAccessIsEnabled &&
              !isCloudImported &&
              (isSharedOnly || isSharedMembership);
            const isEditing = editingWorkspaceId === candidate.id;
            const leaveIsPending = pendingWorkspaceLeaveId === candidate.id;
            const isSharedAccess = isSharedOnly || isSharedMembership;
            const ownerSharedSignalIsVisible = isOwner &&
              !isSharedAccess &&
              ((candidate.memberCount ?? 1) > 1 ||
                (candidate.pendingInvitationCount ?? 0) > 0);

            return (
              <div
                className="workspace-nav-row"
                key={candidate.id}
              >
                {isEditing ? (
                  <form className="workspace-row-editor" onSubmit={(event) => void submitWorkspaceEdit(event)}>
                    <span
                      className="workspace-color-dot"
                      style={{ backgroundColor: candidate.color ?? '#184c48' }}
                    />
                    <input
                      aria-label={t('editBoard')}
                      autoFocus
                      onChange={(event) => setEditingWorkspaceName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.stopPropagation();
                          cancelWorkspaceEdit();
                        }
                      }}
                      type="text"
                      value={editingWorkspaceName}
                    />
                    <button
                      className="tiny-icon-button"
                      disabled={!editingWorkspaceName.trim()}
                      title={t('saved')}
                      type="submit"
                    >
                      <Icon name="check" />
                    </button>
                    <button
                      className="tiny-icon-button"
                      onClick={cancelWorkspaceEdit}
                      title={t('cancel')}
                      type="button"
                    >
                      <Icon name="close" />
                    </button>
                    {canDelete ? (
                      <button
                        className="tiny-icon-button danger-icon-button"
                        onClick={() => setPendingDeleteWorkspace(candidate)}
                        title={t('deleteBoard')}
                        type="button"
                      >
                        <Icon name="trash" />
                      </button>
                    ) : null}
                  </form>
                ) : (
                  <button
                    aria-current={workspace?.id === candidate.id ? 'page' : undefined}
                    className={`nav-item workspace-nav-item${isSharedAccess ? ' is-shared-access' : ''}`}
                    disabled={!workspaceAccessIsEnabled}
                    onClick={() => {
                      onSelectWorkspace(candidate.id);
                      closeMobileSidebar();
                    }}
                    aria-label={formatWorkspaceName(candidate.name, t)}
                    title={isSharedAccess
                      ? `${formatWorkspaceName(candidate.name, t)} - ${t('sharedWorkspace')}`
                      : formatWorkspaceName(candidate.name, t)}
                    type="button"
                  >
                    <span className="workspace-color-dot" style={getSidebarStyle(candidate.color ?? null)} aria-hidden="true">
                      {sidebarIsCollapsed && Array.from(candidate.name.trim())[0]?.toLocaleUpperCase()}
                    </span>
                    <span className="nav-label">{formatWorkspaceName(candidate.name, t)}</span>
                    {isCloudImported ? (
                      <span className="cloud-workspace-badge" title={t('cloudSync')}>
                        <Icon name="cloud" />
                      </span>
                    ) : null}
                    {ownerSharedSignalIsVisible ? (
                      <span className="owner-workspace-badge" title={t('roleOwner')}>
                        <Icon name="crown" />
                      </span>
                    ) : null}
                    {isSharedAccess ? (
                      <span className="shared-workspace-badge" title={t('sharedWorkspace')}>
                        <Icon name={isSharedOnly ? 'users' : 'user'} />
                        {isSharedOnly ? candidate.sharedTaskCount ?? 0 : null}
                      </span>
                    ) : null}
                  </button>
                )}
                <span className="workspace-row-actions">
                  {canEdit && !isEditing ? (
                    <button
                      className="tiny-icon-button workspace-row-action"
                      onClick={() => startWorkspaceEdit(candidate)}
                      title={t('editBoard')}
                      type="button"
                    >
                      <Icon name="edit" />
                    </button>
                  ) : null}
                  {canLeave ? (
                    leaveIsPending ? (
                      <span className="workspace-row-confirm">
                        <button
                          className="tiny-icon-button"
                          onClick={() => void onLeaveWorkspaceAccess(candidate.id)}
                          title={t('leaveBoard')}
                          type="button"
                        >
                          <Icon name="check" />
                        </button>
                        <button
                          className="tiny-icon-button"
                          onClick={() => setPendingWorkspaceLeaveId(null)}
                          title={t('cancel')}
                          type="button"
                        >
                          <Icon name="close" />
                        </button>
                      </span>
                    ) : (
                      <button
                        className="tiny-icon-button workspace-row-action"
                        onClick={() => setPendingWorkspaceLeaveId(candidate.id)}
                        title={t('leaveBoard')}
                        type="button"
                      >
                        <Icon name="logout" />
                      </button>
                    )
                  ) : null}
                </span>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-separator" />

        <div className="sidebar-section-label">
          <span>{t('wallViews')}</span>
        </div>

        <nav className="view-nav" aria-label={t('wallViews')}>
          {visibleSavedViews.map((view) => (
            <button
              aria-current={mode === 'tasks' && currentViewId === view.id ? 'page' : undefined}
              className="nav-item"
              disabled={!workspaceAccessIsEnabled}
              key={view.id}
              onClick={() => {
                onSelectView(view.id);
                closeMobileSidebar();
              }}
              aria-label={`${view.filter.archive === 'Archived' ? t('archive') : t('activeWall')} (${counts[view.id] ?? 0})`}
              title={view.filter.archive === 'Archived' ? t('archive') : t('activeWall')}
              type="button"
            >
              <Icon name={getViewIcon(view)} />
              <span className="nav-label">{view.filter.archive === 'Archived' ? t('archive') : t('activeWall')}</span>
              <span className="nav-count">{counts[view.id] ?? 0}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-separator sidebar-separator-actions" />

        <div className="sidebar-actions">
          {!currentUser ? (
            <button
              aria-current={mode === 'tour' ? 'page' : undefined}
              className="nav-item"
              title={t('tour')}
              aria-label={t('tour')}
              onClick={() => {
                onOpenTour();
                closeMobileSidebar();
              }}
              type="button"
            >
              <Icon name="help" />
              <span className="nav-label">{t('tour')}</span>
            </button>
          ) : null}
          <button
            className="nav-item"
            disabled={!workspaceAccessIsEnabled}
            title={t('settings')}
            aria-label={t('settings')}
            onClick={() => {
              onOpenSettings();
              closeMobileSidebar();
            }}
            type="button"
          >
            <Icon name="settings" />
            <span className="nav-label">{t('settings')}</span>
            <span className="nav-count">{language.toUpperCase()}</span>
          </button>
          <button
            className="nav-item"
            title={t('account')}
            aria-label={accountNotificationCount ? `${t('account')} (${accountNotificationCount})` : t('account')}
            onClick={() => {
              onOpenAccount();
              closeMobileSidebar();
            }}
            type="button"
          >
            <Icon name="user" />
            <span className="nav-label">{t('account')}</span>
            {accountNotificationCount > 0 ? (
              <span className="nav-count notification-badge">{accountNotificationCount}</span>
            ) : temporarySessionIsActive ? (
              <span className="nav-count">{t('guestModeShort')}</span>
            ) : localDesktopSessionIsActive ? (
              <span className="nav-count local-nav-count">{t('localDesktopModeShort')}</span>
            ) : null}
          </button>
          <button
            className="refresh-button"
            disabled={!workspaceAccessIsEnabled}
            aria-label={t('refresh')}
            title={t('refresh')}
            onClick={onRefresh}
            type="button"
          >
            <Icon name="refresh" />
            <span className="nav-label">{t('refresh')}</span>
          </button>
          {temporarySessionIsActive ? (
            <button className="nav-item guest-warning-link" title={t('guestModeShort')} aria-label={t('guestModeShort')} onClick={() => { onOpenAccount(); closeMobileSidebar(); }} type="button">
              <Icon name="waiting" />
              <span className="nav-label">{t('guestModeShort')}</span>
            </button>
          ) : null}
          <div className="sidebar-footer">
            <span
              className="connection-indicator"
              data-state={displayedConnectionState}
              title={connectionTitle}
            >
              <span />
              <strong>{displayedConnectionLabel}</strong>
              {lastPingedAt ? (
                <small>{formatRelativeDate(lastPingedAt)}</small>
              ) : null}
            </span>
            <a href="https://github.com/bheldbo/DumpTether" rel="noreferrer" target="_blank">
              GitHub
            </a>
          </div>
        </div>
      </aside>
      {!sidebarIsCollapsed ? (
        <button
          aria-label={t('close')}
          className="mobile-sidebar-backdrop"
          onClick={onToggleSidebar}
          type="button"
        />
      ) : null}
      {pendingDeleteWorkspace ? (
        <DeleteWorkspaceDialog
          onClose={() => setPendingDeleteWorkspace(null)}
          onDelete={async () => {
            await onDeleteWorkspace(pendingDeleteWorkspace.id);
            setPendingDeleteWorkspace(null);
          }}
          t={t}
          workspace={pendingDeleteWorkspace}
        />
      ) : null}
    </>
  );
}
