import { useEffect, useRef, useState } from 'react';
import { boardAccent } from '../../taskUtils';
import type { ProjectResponse } from '../../types';
import { Icon } from '../../components/Icon';
import type { Translate } from '../../localization';
import type { CreateTaskItemOptions } from './taskWallTypes';

interface DraftTaskCardProps {
  onCancel: () => void;
  onSubmit: (title: string, options: CreateTaskItemOptions) => Promise<boolean>;
  onListProjects?: (options: { workspaceId: string; signal: AbortSignal }) => Promise<ProjectResponse[]>;
  onWorkspaceChange?: (workspaceId: string) => void;
  projects: Array<{ id: string; name: string; color?: string | null }>;
  selectedProjectId: string;
  t: Translate;
  workspaceColor: string | null;
  workspaceId: string;
  workspaceName: string;
  workspaceOptions?: Array<{ id: string; name: string }>;
}

export function DraftTaskCard({
  onCancel, onSubmit, onWorkspaceChange, onListProjects, projects: boardProjects, selectedProjectId,
  t, workspaceColor, workspaceId, workspaceName, workspaceOptions = [],
}: DraftTaskCardProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(selectedProjectId);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<{ id: string; items: ProjectResponse[] | null } | null>(null);
  const projects = onListProjects ? (loaded?.id === workspaceId ? loaded.items ?? [] : []) : boardProjects;
  useEffect(() => {
    if (!onListProjects || !workspaceId) return;
    const controller = new AbortController();
    const { signal } = controller;
    onListProjects({ workspaceId, signal }).then(
      (items) => { if (!signal.aborted) setLoaded({ id: workspaceId, items }); },
      () => { if (!signal.aborted) setLoaded({ id: workspaceId, items: null }); },
    );
    return () => controller.abort();
  }, [workspaceId, onListProjects]);
  const project = projects.find((item) => item.id === category);

  useEffect(() => {
    const element = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    input.current?.focus();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  const cancel = () => {
    if (saving) return;
    if ((title.trim() || description.trim()) && !window.confirm(t('discardDraft'))) return;
    onCancel();
  };

  return (
    <dialog ref={dialog} className="draft-dialog" aria-labelledby="create-heading" aria-modal="true"
      onCancel={(event) => { event.preventDefault(); cancel(); }}
      onClick={(event) => { if (event.target === event.currentTarget) cancel(); }}>
      <form onSubmit={async (event) => {
        event.preventDefault();
        if (saving || !title.trim() || !workspaceId) return;
        setSaving(true);
        setFailed(false);
        try {
          const created = await onSubmit(title.trim(), {
            workspaceId, description: description.trim() || undefined,
            category: project?.name ?? null, projectId: project?.id ?? null,
          });
          setFailed(!created);
        } catch {
          setFailed(true);
        } finally {
          setSaving(false);
        }
      }}>
        <header>
          <Icon name="note" />
          <h2 id="create-heading">{t('newTask')}</h2>
          <button type="button" className="icon-button" disabled={saving} aria-label={t('close')} onClick={cancel}>
            <Icon name="close" />
          </button>
        </header>
        <fieldset disabled={saving}>
          {onWorkspaceChange ? (
            <label>{t('board')}
              <select required value={workspaceId} onChange={(event) => {
                setCategory('');
                setLoaded(null);
                onWorkspaceChange(event.target.value);
              }}>
                <option value="">{t('chooseBoard')}</option>
                {workspaceOptions.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}
              </select>
            </label>
          ) : (
            <div className="draft-board-name">
              <span className="workspace-color-dot" style={{ backgroundColor: boardAccent(workspaceId, workspaceColor) }} />
              {workspaceName}
            </div>
          )}
          <div className="draft-paper">
            <input ref={input} aria-label={t('taskTitleRequired')} required value={title}
              placeholder={t('newTaskTitlePlaceholder')} onChange={(event) => setTitle(event.target.value)} />
            <textarea rows={3} value={description} aria-label={t('taskDescription')}
              placeholder={t('optionalDescription')} onChange={(event) => setDescription(event.target.value)} />
          </div>
          {onListProjects && workspaceId && !loaded && <p role="status">{t('loadingCategories')}</p>}
          {loaded?.items === null && <p role="alert">{t('categoriesUnavailable')}</p>}
          {projects.length > 0 && (
            <label>{t('category')}
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">{t('noCategory')}</option>
                {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          {failed && <p role="alert">{t('taskCreateFailed')}</p>}
          <p>{t('draftTaskHelp')}</p>
        </fieldset>
        <footer>
          <button type="button" onClick={cancel} disabled={saving}>{t('cancel')}</button>
          <button type="submit" disabled={saving || !title.trim() || !workspaceId}>
            <Icon name="plus" />{saving ? t('saving') : t('addTask')}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
