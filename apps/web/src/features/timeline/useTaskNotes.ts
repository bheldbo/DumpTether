import { useRef } from 'react';
import { addTaskTimelineEntry, deleteTaskTimelineEntry, updateTaskTimelineEntry } from '../../api';
import { getErrorMessage } from '../../appUtils';
import type { TaskItemDetailResponse, AddTaskTimelineEntryRequest, UpdateTaskTimelineEntryRequest } from '../../types';

export interface NoteActions {
  onAddTimelineEntry: (request: AddTaskTimelineEntryRequest) => Promise<void>;
  onUpdateTimelineEntry: (id: string, request: UpdateTaskTimelineEntryRequest) => Promise<void>;
}

export function useTaskNotes(
  selected: TaskItemDetailResponse | null,
  apply: (task: TaskItemDetailResponse) => void,
  sync: (workspaceId: string) => Promise<void>,
  report: (message: string, tone: 'error') => void,
) {
  // Each write returns the complete timeline. Serialize rapid ticks so a
  // slower response cannot revert a later checkbox or pending deletion.
  const queue = useRef(Promise.resolve());
  const write = (operation: (id: string, options: { workspaceId: string }) => Promise<TaskItemDetailResponse>) => {
    if (!selected) return Promise.reject(new Error('No selected task'));
    const result = queue.current.then(async () => {
      const updated = await operation(selected.id, { workspaceId: selected.workspaceId });
      apply(updated);
      void sync(updated.workspaceId);
    });
    queue.current = result.catch((error) => report(getErrorMessage(error), 'error'));
    return result;
  };

  return {
    addNote: (request: AddTaskTimelineEntryRequest) =>
      write((id, options) => addTaskTimelineEntry(id, request, options)),
    updateNote: (entryId: string, request: UpdateTaskTimelineEntryRequest) =>
      write((id, options) => updateTaskTimelineEntry(id, entryId, request, options)),
    deleteNote: (entryId: string) =>
      write((id, options) => deleteTaskTimelineEntry(id, entryId, options)),
  };
}
