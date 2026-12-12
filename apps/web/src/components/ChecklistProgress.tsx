import type { Translate } from '../localization';
import type { ChecklistCounts } from '../types';

export function ChecklistProgress({ counts, t }: {
  counts: ChecklistCounts;
  t: Translate;
}) {
  const { checkedCount, checkboxCount } = counts;
  if (!checkboxCount) return null;

  return (
    <span className="checklist-progress" data-complete={checkedCount === checkboxCount}>
      <progress aria-label={t('checklist')} value={checkedCount} max={checkboxCount} />
      <span>{checkedCount}/{checkboxCount} {t('checked')}</span>
    </span>
  );
}
