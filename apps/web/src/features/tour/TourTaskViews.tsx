import { useState } from 'react';
import { ChecklistProgress } from '../../components/ChecklistProgress';
import { Icon } from '../../components/Icon';
import type { Translate } from '../../localization';
import { getTaskCardStyle } from '../../taskUtils';
import type { AddTaskTimelineEntryRequest } from '../../types';
import { SubtaskPreviews } from '../task-wall/SubtaskPreviews';
import { NoteComposer } from '../timeline/TimelinePanel';
import { tourColors, type TourTask, type TourMember } from './tourData';

function tourProgress(task: TourTask) {
  const entries = [...task.entries, ...task.subtasks.flatMap((child) => child.entries)];
  return {
    checkedCount: entries.filter((entry) => entry.done).length,
    checkboxCount: entries.filter((entry) => entry.done !== undefined).length,
  };
}

function previews(task: TourTask) {
  return task.subtasks.map((child) => ({
    id: child.id, title: child.title, status: child.status, color: tourColors[child.color], ...tourProgress(child),
  }));
}

export function TourTaskCard({ onOpen, task, expanded, onToggle, t }: {
  onOpen: (id: string) => void;
  task: TourTask;
  expanded: boolean;
  onToggle: () => void;
  t: Translate;
}) {
  return (
    <article className="tour-task-card" data-color={task.color} style={getTaskCardStyle(tourColors[task.color])}>
      <button className="tour-task-card-main" onClick={() => onOpen(task.id)} type="button">
        <span className="tour-task-topline"><strong>{task.title}</strong><span className="tour-task-indicators">{task.members.length > 1 ? <small className="note-count" title={`${t('sharing')}: ${task.members.map((member) => member.name).join(', ')}`}><Icon name="users" />{task.members.length}</small> : null}<small>{task.updated}</small></span></span>
        <span className="tour-task-note">{task.note}</span>
        <ChecklistProgress counts={tourProgress(task)} t={t} />
        <span className="tour-task-meta"><span><Icon name="status" />{task.status}</span><span><Icon name="tag" />{task.category}</span>{task.followUp !== 'none' ? <span data-overdue={task.followUp === 'overdue'}><Icon name="calendarX" />{task.followUpLabel}</span> : null}</span>
        <span className="tour-task-open">{t('tourOpenTask')} <Icon name="back" /></span>
      </button>
      {task.subtasks.length > 0 && (
        <SubtaskPreviews subtasks={previews(task)} expanded={expanded} selecting={false} onToggle={onToggle} onOpen={onOpen} t={t} />
      )}
    </article>
  );
}

// The tour keeps examples in memory and has no unsaved-changes prompt.
const ignoreDraft = () => {};

export function TourTaskDetail({ boardName, task, parent, backToParent, onBack, onOpenBoard, onOpenParent, onOpenTask, onCheck, onAddNote, t }: {
  boardName: string;
  task: TourTask;
  parent?: TourTask;
  backToParent: boolean;
  onBack: () => void;
  onOpenBoard: () => void;
  onOpenParent: (id: string) => void;
  onOpenTask: (id: string) => void;
  onCheck: (id: string, checked: boolean) => void;
  onAddNote: (request: AddTaskTimelineEntryRequest) => Promise<void>;
  t: Translate;
}) {
  const [expanded, setExpanded] = useState(false);
  const closeLabel = t(backToParent ? 'backToParent' : 'backToWall');
  return (
    <section className="tour-task-detail" data-color={task.color} style={getTaskCardStyle(tourColors[task.color])}>
      <header className="tour-detail-path">
        <button className="tour-path-back" onClick={onBack} title={closeLabel} aria-label={closeLabel} type="button">
          <Icon name="back" /><span>{closeLabel}</span>
        </button>
        <nav aria-label={t('taskPath')}>
          <button onClick={onOpenBoard} type="button">{boardName}</button><span aria-hidden="true">›</span>
          {parent && <><button onClick={() => onOpenParent(parent.id)} type="button">{parent.title}</button><span aria-hidden="true">›</span></>}
          <strong aria-current="page">{task.title}</strong>
        </nav>
      </header>
      {task.members.length > 0 && <TourMembers members={task.members} />}
      {task.description && <div className="tour-task-description"><small>{t('tourDescriptionLabel')}</small><p>{task.description}</p></div>}
      {task.subtasks.length > 0 && (
        <SubtaskPreviews subtasks={previews(task)} expanded={expanded} selecting={false} onToggle={() => setExpanded(!expanded)} onOpen={onOpenTask} t={t} />
      )}
      <div className="tour-task-detail-fields"><span><small>{t('status')}</small><strong>{task.status}</strong></span><span><small>{t('category')}</small><strong>{task.category}</strong></span><span><small>{t('followUp')}</small><strong>{task.followUpLabel || t('noFollowUp')}</strong></span></div>
      <div className="tour-task-detail-notes">
        <header><h4>{t('notes')}</h4><ChecklistProgress counts={tourProgress(task)} t={t} /></header>
        <NoteComposer onAdd={onAddNote} onDirty={ignoreDraft} t={t} />
        {task.entries.map((entry) => (
          <div className="tour-entry-row" key={entry.id}>
            {entry.done !== undefined && (
              <input
                aria-label={entry.text}
                checked={entry.done}
                className="tour-entry-check"
                onChange={(event) => onCheck(entry.id, event.target.checked)}
                type="checkbox"
              />
            )}
            <span><strong>{entry.text}</strong><small>{entry.author} · {entry.time}</small></span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function TourMembers({ members }: { members: TourMember[] }) {
  return <span className="member-chip-strip tour-member-list">{members.map((member) => <span className={`member-chip ${member.id === 'bjarke' ? 'member-chip-owner' : ''}`} key={member.id} title={`${member.name} · ${member.role}`}><Icon name={member.kind === 'group' ? 'users' : member.id === 'bjarke' ? 'crown' : 'user'} />{member.name}</span>)}</span>;
}
