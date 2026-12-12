import { useId } from 'react';
import { ChecklistProgress } from '../../components/ChecklistProgress';
import type { Translate } from '../../localization';
import { getTaskCardStyle } from '../../taskUtils';
import type { TaskSubtaskPreviewResponse } from '../../types';

const previewLimit = 3;

export function SubtaskPreviews({ subtasks, expanded, selecting, onToggle, onOpen, t }: {
  subtasks: TaskSubtaskPreviewResponse[];
  expanded: boolean;
  selecting: boolean;
  onToggle: () => void;
  onOpen: (id: string) => void;
  t: Translate;
}) {
  const listId = useId();
  const hidden = subtasks.length - previewLimit;
  const visible = expanded ? subtasks : subtasks.slice(0, previewLimit);

  return (
    <div className="task-card-subtask-notes">
      <div className="task-card-subtask-heading">
        <span>{t('subtasks')} <span className="subtask-total">{subtasks.length}</span></span>
        {hidden > 0 && (
          <button
            aria-controls={listId}
            aria-expanded={expanded}
            className="task-card-subtask-overflow"
            disabled={selecting}
            onClick={onToggle}
            type="button"
          >
            {expanded ? t('collapseSubtasks') : `… +${hidden}`}
            {!expanded && <span className="sr-only"> {t('subtaskCount')}</span>}
          </button>
        )}
      </div>
      <div className="task-card-subtask-list" id={listId}>
        {visible.map((child) => (
          <button
            key={child.id}
            className="task-card-subtask-note"
            disabled={selecting}
            onClick={() => onOpen(child.id)}
            style={getTaskCardStyle(child.color)}
            title={child.status ? `${child.title} · ${child.status}` : child.title}
            type="button"
          >
            <span>{child.title}</span>
            <ChecklistProgress counts={child} t={t} />
          </button>
        ))}
      </div>
    </div>
  );
}
