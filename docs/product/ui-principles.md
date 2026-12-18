# Task Wall UI Principles

DumpTether should feel like a lightweight personal sticker wall backed by a structured database: quick to dump into, quick to scan, and powerful to filter when the wall gets noisy.

## Task Wall

- The task wall is the default working surface.
- Separate the global All tasks overview from boards and from the active/archive views of the current board. Keep board shortcuts and view controls usable when the desktop sidebar is collapsed. On tablets and phones open a drawer over the wall without pushing tasks down.
- Keep the board title, member controls and sort action easy to reach. Use one scrolling category strip on narrow screens. Keep sort available on phones and reveal extra filters on request.
- Selection persists when the action menu, a dialog or its backdrop is dismissed. Show the selected count with a clear exit control. Escape dismisses the top layer first. A board or view change clears selection.
- The top header should identify the current board and active filters without feeling like a dashboard.
- Board and task colors are lightweight user-defined grouping cues.
- Task cards should look and behave like plain post-it notes.
- The task's chosen color belongs to the whole card, not a small label or category strip.
- The wall card is for scanning, not editing.
- A card should show title, latest note content, small status/category/date signals, follow-up date when set, whether notes exist, and a muted `Subtasks`/`Underopgaver` section with up to three tiny note-like child previews plus an `… +N` button. Expand that card in place, keep every child individually reachable and offer Show fewer. Preserve expansion on Back. In select mode taps select the parent.
- Clicking a card should focus that task and let it fill the workspace.
- Color, status, category, title, dates, description and notes are edited in the focused task surface.
- User-configured statuses may have colors; use the color consistently on compact status chips without competing with the task card color.
- Every focused task must retain visible hierarchy context and feel like a document in that path: Board → Task for a root task and Board → Parent → Subtask for a child. Board and parent segments are clickable. Back returns to the surface that opened the child; deleting a child returns to its parent.
- Subtasks cannot be shared directly. Sharing is available at board and root-task level only.
- Subtasks use status such as `Done` for completion. Their destructive action is a confirmed permanent Delete, not Archive.
- Keep the board name and color together. Align members with the invitation and sort controls. Use the row below for categories, with distinct filter and edit buttons. Keep category editing outside the scrolling strip.
- Creating a task should start from a compact `+` action so the wall keeps the screen.
- Keep the wall in place behind the task draft. Enter in the title creates the task when a board is set. Allow an optional description and board-specific category, and confirm before discarding entered text.
- The active board supplies the categories. After a board choice in All tasks, load only that board's categories and ignore older responses.
- After creation, focus the new task.
- Quick syntax such as `Call Jan #Waiting` or `Order trackers @Procurement` is future work, not MVP behavior yet.

Keep the folder icon on the current path segment. Pin angles vary by task ID
and remain fixed during sorting and filtering. Preserve drafts across live
updates. Blurring an unchanged field should close it without a request.
Use one continuous paper surface for task details and ruled notes.

## Notes

- Notes should feel like a simple email/message track inside a task.
- Pressing Enter in the note box adds the note.
- Shift+Enter inserts a newline.
- After adding a note, the note box clears and keeps focus.
- Default note rendering should show date/time and content.
- Avoid noisy labels such as `Note created`, `Timeline entry created`, and `Field changed` in the default note view.
- Match inline editors to the displayed text's size, line wrapping and position. Opening or canceling an edit should leave neighboring content in place. Grow with the text, preserve visible drafts and let Escape cancel without saving. Keep the note composer separate from inline editing.
- Existing notes can be edited or deleted with small inline controls.
- Deleting a note should use a small inline confirmation or an undo pattern.

## Filters

- Temporary filters should not require saving a view.
- The wall should have compact filters for text, status, category, color, board, follow-up, and not-touched age.
- Color filters should operate on the user's chosen task color, whatever that color means to them.
- Color filters should show both a swatch and the color code.
- Suggested view colors should come from colors that exist on active or archived tasks.
- Reset filters should be obvious when filters are active.
- Personal filters may be temporary or reusable.
- `All Tasks` and `Archive` are system surfaces. All Tasks is an aggregate overview, never a task owner: creating there requires an explicit real board, and a user with no real board is guided into board creation. All Tasks may be hidden through personal display settings but cannot be deleted.
- Organization-managed saved views are deferred until enterprise team workflows are deliberately designed.
- Do not build a full advanced query builder yet.

## Localization

- The UI should support English and Danish first.
- Settings and Account share a dialog header and section navigation. On phones keep the close button and sections reachable while the content scrolls.
- Settings holds language and keyboard shortcuts, status colors and board cleanup. Account separates profile, invitations and email preferences, sessions, help and account deletion. Show pending deletion prominently even outside the deletion section.
- Keep role-dependent controls and confirmation steps intact. All tasks is excluded from profile board memberships.
- Language selection belongs in sidebar settings.
- Localization should cover the main navigation and task-wall controls before deeper admin text.

## Plain tasks and checklists

- A title is sufficient. Offer a description inline on the same colored surface as the path and title. Keep legacy field values readable. Template selection, import and editing are retired.
- Let the available task width determine the layout. Use notes and subtasks side by side when they fit. In narrow layouts keep subtasks in one horizontally scrollable row with Add at the heading so long lists do not push note entry offscreen.
- Keep the title, optional description and checklist together. Use a short Subtask / Underopgave label on child pages. Show dates as quiet text and use compact actions for unset fields. On phones the title below the path replaces the duplicate current breadcrumb.
- Keep search visible. On phones collapse extra filters behind a labeled button showing how many hidden filters are active. Keep reset reachable when collapsed.
- The header's free space and Back arrow with an accessible label follow the opening route. Board and parent links navigate explicitly. Editing, sharing and other controls must never trigger Back. Guard unsaved drafts.
- Text is required for new notes. A checkbox is optional for each entry. Keep the chosen mode for consecutive entries on the same task.
- Show a compact fraction and a progress indicator only when boxes exist. Count each live checkbox once, including every readable direct child's boxes even when collapsed. Plain notes and deleted entries contribute nothing. A parent with 1/1 and a child with 3/4 shows 4/5. Completion is independent of status and archiving.
- Reuse the same progress display in the wall, detail, subtasks and localized tour. Use independent keyboard-accessible controls for card opening and child navigation.

## Product Tour

- Signed-out users should be able to open a localized, client-only example tour without creating an account.
- Example boards and tasks must remain static in browser memory and must never be written to the API or a user's account.
- The tour should demonstrate local task creation, Settings and Account sections, boards, checklists, categories, temporary filters, follow-ups, task colors, and compact note history through realistic scenarios.
- Tour controls should behave like the product where practical: board switching, filtering, and opening a task should be interactive.
- The page must clearly label example data and provide a direct route back to login or the user's task wall.

## Paper and folder style

- Use the supplied pinned-note logo on the sign-in page and its DT mark for compact navigation. Keep the writing area clean and warm. Use blue for actions, yellow for default notes and a small red pin above active titles.
- Give tasks a crisp ink edge and a short shadow. Keep text level and reserve folded corners for the smaller subtask notes. Preserve custom paper colors and legible text.
- Give each board a hanging folder with a readable label. Repeat the board color in its header and All Tasks. If the owner has not chosen a color, derive one from the board ID for display only. Use a dark raised label for the active folder. Edit the name in the folder label. Use borderless edit and trash icons directly on the folder, with visible hover and keyboard focus. Keep the trash icon in the upper right, with Cancel and Save below the name.
- Keep Back and the folder path on a separate row above the task title. Join the header, compact blue subtask strip and warm writing paper into a single sheet. Align their content edges and match ruled lines to the note text line height.

- Place sorted cards into the shortest available column while preserving DOM order. Show status once, name up to two categories and summarize any remainder. In Archive show the archive date instead of stale follow-up reminders.
- Use the shared swatch palette and hex entry for task, board, category and status colors. Dismissing a picker discards uncommitted changes.
- Use the same ink edge for dialogs and action menus, with a single clear close control. Keep the primary action labeled, give email addresses room to wrap and leave enough space for touch controls.
- Show the same folder labels, paper colors, checklists and navigation in the interactive tour. Demo members are individual people. Group sharing remains a future feature.

## Sign-in and task controls

- Keep login, signup and password recovery in the same frame with language controls. On narrow screens, use one scrolling page and omit the full logo illustration. Keep the tour accessible without signing in.
- Use compact rectangular category and member tags. Show the selected state independently of color. Edit a category's name and color together in place.
- Show the archive date on a task and its subtasks. Keep navigation available and direct people to the parent for reopening. Hide editing controls while archived.

## Intentionally Deferred

- Organization-managed saved views.
- AD/group task assignment.
- Calendar or email scanning.
- AI.
- MCP.
- Pasted-note import.
- WiX, MSI packaging, or installer signing.
- Complex kanban.
- Full advanced query builder.
