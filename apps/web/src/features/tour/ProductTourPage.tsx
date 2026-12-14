import { useEffect, useMemo, useRef, useState } from 'react';
import { isDesktopRuntime } from '../../clientRuntime';
import { TourMembers, TourTaskCard, TourTaskDetail } from './TourTaskViews';
import type { AddTaskTimelineEntryRequest } from '../../types';
import { usePackedWall } from '../task-wall/usePackedWall';
import { ColorPickerPopover } from '../../components/ColorPickerPopover';
import { Icon } from '../../components/Icon';
import type { Translate } from '../../localization';
import { getSidebarStyle } from '../../taskUtils';
import { DraftTaskCard } from '../task-wall/DraftTaskCard';
import { PanelNavigation, type PanelSection } from '../settings/PanelNavigation';
import { GuidedTourOverlay } from './GuidedTourOverlay';
import {
  buildTourBoards,
  buildTourGuideSteps,
  type TourBoardId,
  type TourColor,
  type TourFollowUp,
  type TourEntry,
  type TourSurface,
  type TourTask,
} from './tourData';

const guideDismissedKey = 'dumptether:tour-guide-dismissed:v1';

export function ProductTourPage({ onClose, t }: { onClose: () => void; t: Translate }) {
  const boards = useMemo(() => buildTourBoards(t), [t]);
  const desktopRuntime = isDesktopRuntime();
  const guideSteps = useMemo(
    () => buildTourGuideSteps(t, desktopRuntime),
    [desktopRuntime, t],
  );
  const [surface, setSurface] = useState<TourSurface>('wall');
  const [creating, setCreating] = useState(false);
  const [examples, setExamples] = useState<Partial<Record<TourBoardId, TourTask[]>>>({});
  const [boardId, setBoardId] = useState<TourBoardId>('work');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [color, setColor] = useState<'all' | TourColor>('all');
  const [followUp, setFollowUp] = useState<'all' | Exclude<TourFollowUp, 'none'>>('all');
  const [category, setCategory] = useState('all');
  const [taskPath, setTaskPath] = useState<string[]>([]);
  const [guideIndex, setGuideIndex] = useState<number | null>(() => {
    try {
      return window.localStorage.getItem(guideDismissedKey) === 'true' ? null : 0;
    } catch {
      return 0;
    }
  });
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const sourceBoard = boards.find((candidate) => candidate.id === boardId) ?? boards[0];
  const board = { ...sourceBoard, tasks: [...(examples[boardId] ?? []), ...sourceBoard.tasks] };
  const [addedNotes, setAddedNotes] = useState<Record<string, TourEntry[]>>({});
  const nextNoteId = useRef(0);
  function applyEdits(task: TourTask): TourTask {
    const notes = addedNotes[task.id] ?? [];
    return {
      ...task,
      note: notes[0]?.text ?? task.note,
      entries: [...notes, ...task.entries].map((entry) => ({ ...entry, done: checks[entry.id] ?? entry.done })),
      subtasks: task.subtasks.map(applyEdits),
    };
  }
  const tasks = board.tasks.map(applyEdits);
  const selectedId = taskPath[taskPath.length - 1];
  const parent = tasks.find((task) => task.subtasks.some((child) => child.id === selectedId));
  const selectedTask = (parent?.subtasks ?? tasks).find((task) => task.id === selectedId) ?? null;
  const addNote = async (request: AddTaskTimelineEntryRequest) => {
    const text = request.note?.trim();
    if (!selectedId || !text) return;
    const entry = {
      id: `tour-note-${++nextNoteId.current}`,
      text,
      author: t('tourBjarke'),
      time: t('tourToday'),
      done: request.isChecked ?? undefined,
    };
    setAddedNotes((previous) => ({ ...previous, [selectedId]: [entry, ...(previous[selectedId] ?? [])] }));
  };
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleTasks = tasks.filter((task) =>
    (normalizedSearch.length === 0 || `${task.title} ${task.note} ${task.description} ${task.category} ${task.status}`.toLocaleLowerCase().includes(normalizedSearch)) &&
    (status === 'all' || task.status === status) &&
    (color === 'all' || task.color === color) &&
    (followUp === 'all' || task.followUp === followUp) &&
    (category === 'all' || task.category === category));

  useEffect(() => {
    if (guideIndex === null) {
      return;
    }

    const step = guideSteps[guideIndex];
    setSurface(step.surface);
    if (step.boardId) {
      setBoardId(step.boardId);
      setCategory('all');
      setSearch('');
      setStatus('all');
      setColor('all');
      setFollowUp('all');
    }
    setTaskPath(step.taskId ? [step.taskId] : []);
  }, [guideIndex, guideSteps]);

  const dismissGuide = () => {
    setGuideIndex(null);
    try {
      window.localStorage.setItem(guideDismissedKey, 'true');
    } catch {
      // The tour still works when storage is unavailable.
    }
  };

  const selectBoard = (nextBoardId: TourBoardId) => {
    setBoardId(nextBoardId);
    setSearch('');
    setStatus('all');
    setColor('all');
    setFollowUp('all');
    setCategory('all');
    setTaskPath([]);
  };

  return (
    <section className="product-tour-page">
      <header className="tour-intro-band">
        <div>
          <p className="detail-kicker">{t('tourKicker')}</p>
          <h1>{t('tourTitle')}</h1>
          <p>{t('tourIntro')}</p>
        </div>
        <div className="tour-intro-actions">
          <span><Icon name="shield" /> {t('tourExamplesOnly')}</span>
          {guideIndex === null ? (
            <button className="secondary-action" data-active="true" onClick={() => setGuideIndex(0)} type="button"><Icon name="help" />{t('tourStartGuide')}</button>
          ) : null}
          <button className="secondary-action" onClick={onClose} type="button"><Icon name="back" />{t('tourBackToApp')}</button>
        </div>
      </header>

      <nav className="tour-surface-nav" aria-label={t('tourExploreTitle')}>
        <TourNavButton active={surface === 'wall'} icon="list" label={t('tourNavWall')} onClick={() => setSurface('wall')} />
        <TourNavButton active={surface === 'settings'} icon="settings" label={t('settings')} onClick={() => setSurface('settings')} />
        <TourNavButton active={surface === 'account'} icon="user" label={t('account')} onClick={() => setSurface('account')} />
      </nav>

      {surface === 'wall' ? (
        <TourWall
          board={board}
          boards={boards}
          category={category}
          color={color}
          followUp={followUp}
          onCreate={() => setCreating(true)}
          onAddNote={addNote}
          onBack={() => setTaskPath((previous) => previous.slice(0, -1))}
          backToParent={taskPath.length > 1}
          parent={parent}
          onCategory={setCategory}
          onCheck={(id, checked) => setChecks((previous) => ({ ...previous, [id]: checked }))}
          onColor={setColor}
          onFollowUp={setFollowUp}
          onSearch={setSearch}
          onSelectBoard={selectBoard}
          onSelectTask={(id) => setTaskPath((previous) => [...previous, id])}
          onOpenParent={(id) => setTaskPath([id])}
          onStatus={setStatus}
          search={search}
          selectedTask={selectedTask}
          status={status}
          t={t}
          visibleTasks={visibleTasks}
        />
      ) : <TourPreferences key={surface} account={surface === 'account'} t={t} />}

      {creating && (
        <DraftTaskCard
          t={t}
          workspaceId={board.id}
          workspaceName={board.name}
          workspaceColor={board.color}
          projects={board.categories.map((name) => ({ id: name, name }))}
          selectedProjectId={category === 'all' ? '' : category}
          onCancel={() => setCreating(false)}
          onSubmit={async (title, options) => {
            const task: TourTask = {
              id: `sample-${++nextNoteId.current}`, title, note: options.description || t('noNotesYet'),
              description: options.description ?? '', category: options.category || t('noCategory'),
              status: t('noStatus'), color: 'yellow', updated: t('tourToday'), followUp: 'none',
              followUpLabel: '', entries: [], subtasks: [], members: [],
            };
            setExamples((previous) => ({ ...previous, [boardId]: [task, ...(previous[boardId] ?? [])] }));
            selectBoard(boardId);
            setTaskPath([task.id]);
            setCreating(false);
            return true;
          }}
        />
      )}

      {guideIndex !== null ? (
        <GuidedTourOverlay
          currentIndex={guideIndex}
          onClose={dismissGuide}
          onNext={() => guideIndex === guideSteps.length - 1 ? dismissGuide() : setGuideIndex(guideIndex + 1)}
          onPrevious={() => setGuideIndex(Math.max(0, guideIndex - 1))}
          step={guideSteps[guideIndex]}
          stepCount={guideSteps.length}
          t={t}
        />
      ) : null}
    </section>
  );
}

function TourWall({ onCreate, board, boards, category, color, followUp, onAddNote, onBack, backToParent, parent, onOpenParent, onCategory, onCheck, onColor, onFollowUp, onSearch, onSelectBoard, onSelectTask, onStatus, search, selectedTask, status, t, visibleTasks }: {
  onCreate: () => void;
  board: ReturnType<typeof buildTourBoards>[number];
  boards: ReturnType<typeof buildTourBoards>;
  category: string;
  color: 'all' | TourColor;
  followUp: 'all' | Exclude<TourFollowUp, 'none'>;
  onAddNote: (request: AddTaskTimelineEntryRequest) => Promise<void>;
  onBack: () => void;
  backToParent: boolean;
  parent?: TourTask;
  onOpenParent: (id: string) => void;
  onCategory: (category: string) => void;
  onCheck: (id: string, checked: boolean) => void;
  onColor: (color: 'all' | TourColor) => void;
  onFollowUp: (followUp: 'all' | Exclude<TourFollowUp, 'none'>) => void;
  onSearch: (search: string) => void;
  onSelectBoard: (boardId: TourBoardId) => void;
  onSelectTask: (taskId: string) => void;
  onStatus: (status: string) => void;
  search: string;
  selectedTask: TourTask | null;
  status: string;
  t: Translate;
  visibleTasks: TourTask[];
}) {
  const wallRef = usePackedWall(!selectedTask, visibleTasks);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [showSharing, setShowSharing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = [status, color, followUp].filter((value) => value !== 'all').length;
  return (
    <div className="tour-workbench">
      <nav className="tour-board-switcher" aria-label={t('tourBoardsTitle')}>
        {boards.map((candidate) => (
          <div className="workspace-nav-row" key={candidate.id} style={getSidebarStyle(candidate.color)}>
            <button
              className="workspace-nav-item"
              aria-current={candidate.id === board.id ? 'page' : undefined}
              onClick={() => onSelectBoard(candidate.id)}
              type="button"
            >
              <span className="folder-label">{candidate.name}</span>
              {candidate.members.length > 1 && (
                <span className="tour-shared-board-icon" title={t('tourSharedBoardTooltip')}><Icon name="users" /></span>
              )}
            </button>
          </div>
        ))}
      </nav>
      <section className="tour-wall" style={{ '--tour-board-color': board.color } as React.CSSProperties}>
        {selectedTask ? (
          <TourTaskDetail key={selectedTask.id} task={selectedTask} boardName={board.name} backToParent={backToParent}
            parent={parent} onBack={onBack} onOpenBoard={() => onSelectBoard(board.id)} onOpenParent={onOpenParent}
            onOpenTask={onSelectTask} onCheck={onCheck} onAddNote={onAddNote} t={t} />
        ) : <>
          <header className="tour-wall-header">
            <div className="workspace-title-block">
              <div className="tour-wall-title-copy"><p className="detail-kicker">{t('tourExampleBoard')}</p><h2>{board.name}</h2><p>{board.story}</p></div>
            </div>
            <div className="tour-people">
              <TourMembers members={board.members} />
              <button type="button" className="wall-invite-button" aria-expanded={showSharing} onClick={() => setShowSharing(!showSharing)}>
                <Icon name="userPlus" />{t('inviteMember')}
              </button>
            </div>
            <button type="button" className="tour-create" onClick={onCreate}>
              <Icon name="plus" />{t('addTask')}
            </button>
            <div className="tour-category-row" aria-label={t('category')}>
              <button aria-pressed={category === 'all'} onClick={() => onCategory('all')} type="button">{t('allProjects')}</button>
              {board.categories.map((candidate) => <button aria-pressed={category === candidate} key={candidate} onClick={() => onCategory(category === candidate ? 'all' : candidate)} type="button"><Icon name="tag" />{candidate}</button>)}
            </div>
          </header>
          {showSharing && <p className="tour-example-note">{t('tourSharingHelp')} {t('tourExamplesOnly')}</p>}

          <div className="tour-filter-bar" data-expanded={filtersOpen}>
            <label><span className="sr-only">{t('tourFilterPlaceholder')}</span><Icon name="search" /><input onChange={(event) => onSearch(event.target.value)} placeholder={t('tourFilterPlaceholder')} type="search" value={search} /></label>
            <button type="button" className="tour-filter-disclosure" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
              {t('filters')}{filterCount ? ` (${filterCount})` : ''}
            </button>
            <select aria-label={t('status')} onChange={(event) => onStatus(event.target.value)} value={status}><option value="all">{t('anyStatus')}</option>{[...new Set(board.tasks.map((task) => task.status))].map((option) => <option key={option} value={option}>{option}</option>)}</select>
            <div className="tour-color-filter" aria-label={t('color')}>
              <button aria-label={t('anyColor')} aria-pressed={color === 'all'} onClick={() => onColor('all')} type="button"><Icon name="filterOff" /></button>
              {(['yellow', 'blue', 'green', 'pink'] as const).map((option) => <button aria-label={t(`tourColor${capitalize(option)}` as Parameters<Translate>[0])} aria-pressed={color === option} data-color={option} key={option} onClick={() => onColor(color === option ? 'all' : option)} type="button" />)}
            </div>
            <select aria-label={t('followUp')} onChange={(event) => onFollowUp(event.target.value as typeof followUp)} value={followUp}><option value="all">{t('anyFollowUp')}</option><option value="soon">{t('tourDueSoon')}</option><option value="overdue">{t('tourOverdue')}</option></select>
          </div>
          <div className="tour-task-grid" ref={wallRef}>
            {visibleTasks.map((task) => (
              <TourTaskCard key={task.id} task={task} t={t} onOpen={onSelectTask} expanded={Boolean(expandedCards[task.id])}
                onToggle={() => setExpandedCards((previous) => ({ ...previous, [task.id]: !previous[task.id] }))} />
            ))}
            {visibleTasks.length === 0 ? <p className="tour-empty-state">{t('tourNoResults')}</p> : null}
          </div>
        </>}
      </section>
    </div>
  );
}

function TourPreferences({ account, t }: { account: boolean; t: Translate }) {
  const sections: PanelSection[] = account ? [
    { key: 'profile', label: t('profile'), icon: 'user' },
    { key: 'notifications', label: t('notifications'), icon: 'mail' },
    { key: 'sessions', label: t('sessions'), icon: 'shield' },
    { key: 'help', label: t('help'), icon: 'help' },
  ] : [
    { key: 'general', label: t('settingsGeneral'), icon: 'settings' },
    { key: 'statuses', label: t('statuses'), icon: 'status' },
    { key: 'cleanup', label: t('cleanup'), icon: 'trash' },
  ];
  const [active, setActive] = useState(sections[0].key);
  const [sampleLanguage, setSampleLanguage] = useState('');
  const [colors, setColors] = useState(['#3695fa', '#ffdf3b', '#20b466']);
  const copy: Record<string, string> = {
    general: t('tourExamplesOnly'), statuses: t('tourStatusSettingsHelp'), cleanup: t('cleanupFuture'),
    profile: t('tourProfileBody'), notifications: t('emailNotificationsHelp'),
    sessions: t('tourSessionHelp'), help: t('accountHelpIntro'),
  };
  return (
    <section className="tour-example-panel">
      <header className="panel-title">
        <Icon name={account ? 'user' : 'settings'} />
        <h2>{account ? t('account') : t('settings')}</h2>
      </header>
      <div className="panel-layout">
        <PanelNavigation sections={sections} active={active} onSelect={setActive} label={account ? t('account') : t('settings')} />
        <div className="panel-content">
          <section className="settings-section">
            <h3>{active === 'general' ? t('language') : sections.find((item) => item.key === active)?.label}</h3>
            <p>{copy[active]}</p>
            {active === 'general' && (
              <div className="language-choices">
                {(['english', 'danish'] as const).map((language) => (
                  <button type="button" key={language} aria-pressed={sampleLanguage === language}
                    onClick={() => setSampleLanguage(language)}>
                    {t(language)}{sampleLanguage === language && <Icon name="check" />}
                  </button>
                ))}
              </div>
            )}
            {active === 'statuses' && (
              <div className="settings-chip-list">
                {[t('tourStatusActive'), t('tourStatusWaiting'), t('tourStatusDone')].map((name, index) => (
                  <span key={name} className="settings-status-chip">
                    <ColorPickerPopover label={name} color={colors[index]} t={t} clearable={false}
                      onChange={color => setColors(colors.map((value, i) => i === index ? color : value))} />
                    {name}
                  </span>
                ))}
              </div>
            )}
            {active === 'profile' && <p>{t('tourCloudOptionalHelp')}</p>}
            {active === 'notifications' && <p>{t('tourSharingHelp')}</p>}
            {active === 'help' && <p>{t('faqChecklistAnswer')}</p>}
          </section>
        </div>
      </div>
      <p className="tour-example-note"><Icon name="shield" />{t('tourExamplesOnly')}</p>
    </section>
  );
}

function TourNavButton({ active, icon, label, onClick }: { active: boolean; icon: 'list' | 'settings' | 'user'; label: string; onClick: () => void }) {
  return <button aria-current={active ? 'page' : undefined} onClick={onClick} type="button"><Icon name={icon} />{label}</button>;
}

function capitalize(value: string) { return `${value.charAt(0).toUpperCase()}${value.slice(1)}`; }
