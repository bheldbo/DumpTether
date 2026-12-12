import type { TaskItemDetailResponse, TaskItemSummaryResponse } from '../../types';

// Detail responses carry the timeline instead of the summary's latest note.
// Replace only the changed child's contribution to a parent's server total.
export function mergeTaskDetail(item: TaskItemSummaryResponse, detail: TaskItemDetailResponse): TaskItemSummaryResponse {
  if (item.id === detail.id) {
    if (item.lastTouchedAt > detail.lastTouchedAt) return item;
    return {
      ...detail,
      latestTimelineEntry: [...detail.timelineEntries].reverse().find((entry) => entry.kind === 'NoteAdded') ?? null,
    };
  }

  if (item.id !== detail.parentTaskItemId) return item;
  const previous = item.subtaskPreviews.find((child) => child.id === detail.id);
  if (!previous) return item;

  const { id, title, color, status, checkedCount, checkboxCount } = detail;
  return {
    ...item,
    checkedCount: item.checkedCount + checkedCount - previous.checkedCount,
    checkboxCount: item.checkboxCount + checkboxCount - previous.checkboxCount,
    subtaskPreviews: item.subtaskPreviews.map((child) =>
      child.id === id ? { id, title, color, status, checkedCount, checkboxCount } : child),
  };
}
