# Delta Notes

A notes app for macOS, Windows and Android. Its name is **Delta Notes** (README, website, About,
update sheet, release titles); installed it's just **Notes** (productName, Android app_name,
window titles, menus), which is also why files are `Notes-<v>…` (the updater matches them). See README.md for
features and build commands.

## Architecture decisions

- The app is a plain React web build (`src/`, Vite → `desktop/web`) in an Electron shell
  (`desktop/`, plain CommonJS, served over `app://`). Not Expo/React Native like the user's other
  apps: a rich-text editor works far better in the DOM. Android wraps the same build in Capacitor
  (below); keep platform code behind `src/lib/storage.ts`.
- Editor: TipTap 3 (`src/editor/`). `setup.ts` lists the extensions; `extensions.ts` has Notes'
  own (collapsible headings via a `collapsed` heading attr + decorations, dashed lists, indent,
  checklist sorting, #tag decorations, Math Notes, find & replace). Everything that isn't text is
  one `attachment` node (`attachment.tsx`, kinds image/scan/sketch/audio/video/pdf/file/link).
- Data: one JSON document (`src/lib/store.ts`, zustand): folders, notes (HTML + derived title,
  text, tags, attachments — `src/lib/content.ts`), settings. Desktop saves it to
  `userData/notes.json` (+ `.bak`). Attachments are files named by a hash of their content in
  `userData/attachments/`, served as `att://file/<id>` (main.cjs sniffs their type).
- Titles (user's request, 2026-11-21): a separate title field above the body (`note.name`; `note.title` = name or the body's first line). Older notes had their first Title heading lifted into it on load (`withName` in store.ts), imports too (`makeNote`). Generate title: `src/lib/titles.ts` (on-device) or Claude via `desktop/ai.cjs` (user's own key in safeStorage, `claude-opus-5-5`, effort low, `fallbacks: "default"`).
- Pinned folders vs subfolders (user's terms, 2026-11-23): top-level folders are the pinned tiles; their
  children are subfolders, shown as chips under the switcher ("All of <pinned>" + one chip each + a
  dashed + chip; with more than two subfolders they fold into the picked chip + a stack of
  rounded letter tiles that opens the row, and picking one folds it again). Opening a folder shows its whole tree (`notesFor`, query.ts; feed duplicates shown
  once). Connected-service folders live under one pinned folder per service with the fixed id
  `svc-<service>` (feeds.ts `ensureServiceFolder`, so devices agree under Sync); `groupFeedFolders`
  moves older top-level ones in at start. Move to (actions.tsx `moveMenu`) has Pinned Folders and
  Subfolders sections and leaves connected folders out.
- Folders `notes` and `quick` (Quick Notes) always exist. Smart Folders are folders with `smart`
  filters (`src/lib/query.ts`). Recently Deleted = notes with `deletedAt` (purged after 30 days).
- Locked notes (`src/lib/lock.ts`): one password; PBKDF2 → AES-GCM; content sealed in
  `note.locked`, title stays readable. Reset Password keeps old locks openable (`lockHistory`).
  Touch ID keeps the password in safeStorage (main.cjs).
- Sync with Google (`src/lib/sync.ts`, `syncRunner.ts`, `drive.ts`): per-entry last-write-wins
  with tombstones over folders/notes/synced settings in `notes-sync.json` in the Drive app
  folder; attachments are `att-<id>` files there. A note changed on both sides since the last sync
  keeps the loser as a "(conflict copy)" (`meta.base`).
- Updater: GitHub Releases of Deli5150/notes; asset names must match `desktop/updater.cjs`
  (`Notes-<v>-mac.zip`, `Notes-Setup-<v>.exe`). The sheet is `src/ui/UpdateSheet.tsx` (same design
  as the user's other apps).
- Betas (user's request, 2026-12-18): versions like `1.0.10-beta.1`; `npm run release` publishes
  them as GitHub pre-releases ("Delta Notes 1.0.10 Beta 1", never "latest"). Settings → Updates →
  Beta versions (`settings.betaUpdates`, per device; desktop main gets it via `updater.setBeta`)
  checks `/releases` and takes the newest including pre-releases; off = `/releases/latest`.
  Ordering: 1.0.9 < 1.0.10-beta.1 < 1.0.10-beta.2 < 1.0.10 (`compareVersions`, release.ts and
  updater.cjs). Android versionCode = (maj·10000+min·100+patch)·100 + (beta N, or 99 for a release),
  build.gradle. Copies older than the toggle never see betas: the first beta is installed by hand.
- Look (user's request, 2026-11-21: "don't make it look like Apple Notes"): Arc-browser style. One
  sidebar (`src/ui/Sidebar.tsx`): search, folders as pinned tiles with an icon (Lucide, emoji, or
  a brand logo from Simple Icons — `brand:<slug>` with its path kept in `folder.logo`, the set
  loaded only when searched, src/lib/brands.ts; the dialog has Icons / Brand Logos / Emoji tabs,
  emoji from emojibase-data via src/lib/emoji.ts, also loaded on first use)
  and colour (`FolderIcon.tsx`; rename, reorder by drag, drop notes on them), a switcher
  dropdown (All Notes / Quick Notes / Unfiled / Smart Folders / Tags / Recently Deleted), then
  the note list. The note is a raised card on the theme-tinted canvas; its toolbar is inside the
  card. Inter is the UI font. Keep the window controls clear: macOS traffic lights (sidebar top
  left, 76px; toolbar left 80px when the sidebar is hidden), Windows caption buttons (40px strip
  above the card, `titleBarOverlay` height 40).
- Themes (`src/lib/themes.ts`): CSS variables on `<html>`, light + dark per theme. The sidebar is
  see-through (macOS vibrancy, Windows 11 Mica) when `translucent` is on. A theme with `style`
  (Nothing, Pixel) also sets `<html data-style>`, and app.css's "Theme looks" section changes its
  fonts and shapes (Doto + Space Mono, Google Sans Flex; all bundled from @fontsource).
- Floating Quick Note: main.cjs `createFloat` opens the page with #float (src/ui/FloatingNote.tsx).
  It starts on a new Quick Note each time it's shown (issue #4). Each window keeps its own store and sends the other its changes (src/lib/windows.ts, relayed by
  main); only the main window saves, and the float starts from its snapshot. Menu keys pressed in
  the float go to it only for FLOAT_COMMANDS. Test hook: steps "float!<js>", "focus:main|float",
  and shot names starting "float" capture that window.
- Shortcuts: main.cjs owns them (every menu item made with `cmd`/`item`, plus `extra`). The menu only
  shows the keys; `onKey` (before-input-event) runs them on both platforms, before the page. Changed
  keys live in `settings.shortcuts` (per device, not synced) and go to main through `applyShortcuts`
  (src/lib/shortcuts.ts). Show keys with `keysLabel`/`useKeys`/`withKeys`, never hardcoded ⌘. On the
  desktop the editor's own format keys are off (setup.ts MENU_KEYS) so a moved shortcut really moves.
- Titles: desktop/native/titles.swift (Apple's on-device model) is built by scripts/native.mjs into
  desktop/bin/notes-titles and shipped as an extraResource on the Mac.
- Android (started 2026-11-22): Capacitor 8 around the same web build (`capacitor.config.ts`,
  webDir desktop/web; `android/` is committed). `npm run android` → signed dist/Notes-<v>.apk
  (scripts/android.mjs; Java 21 from Homebrew openjdk@21; key in credentials/, passwords as
  NOTES_RELEASE_* in ~/.gradle/gradle.properties like the user's other apps; versionCode from
  package.json). Data: notes.json via @capacitor/filesystem (storage.ts, `isAndroid`), attachments
  in IndexedDB. Phones (≤700px, src/lib/phone.ts) show one screen at a time: the sidebar, then the
  note (`ui.phoneNote`, back button / `backToList`); tablets keep the desktop layout. Native bits:
  NotesNativePlugin.java: edge to edge on every WebView (Capacitor's SystemBars insets handling is
  off in capacitor.config.ts; the plugin sends the bars' sizes as --safe-area-inset-*, zeroes the
  bars for the WebView without consuming insets so the keyboard still works, and pads for the
  keyboard), bar icon colour, sign-in, updater (src/lib/android.ts). Sideways (landscape) the status bar is hidden (`statusBarFor`, swipe down shows it for a moment; user's request 2026-12-26), the insets also keep 0.3× the rounded screen corners' radius clear (`cornerRoom`), and the wide layout (`.app.is-android:not(.is-phone)`, a phone sideways or a tablet) is padded by all four insets, so the camera hole, gesture bar and corners don't cover anything; what floats above it keeps clear too (the scrim is padded so dialogs and Settings centre in the safe area, the toast and update card are moved in, and menus, dropdowns and the format panel clamp to `safeArea()` in src/lib/phone.ts).
  Icons from assets/src/icon.svg by `npm run icons` (adaptive icon too). Google sign-in: Google's
  Android authorization API (`googleAuthorize`, play-services-auth) gives drive.appdata access
  tokens; it needs Android OAuth clients (package app.notes.android + the release and debug key
  SHA-1s; "Notes Android (release)" and "(debug)" exist in notes-515500 since 2026-11-22), no secret. Updater: src/lib/updater.ts checks GitHub for
  `Notes-<v>.apk`, `downloadUpdate`/`installUpdate` in the plugin (SHA-256 checked, FileProvider,
  "Install unknown apps" the first time); same sheet as the desktop. Debug builds allow cleartext
  (app/src/debug) for testing it against a local server. Not done yet: Generate title beyond basic. Screenshots: a debug APK lets Chrome DevTools in
  (`adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`), then `window.__notes`.
- Phone look (user's request, 2026-12-26: "copy the buttons and animations from SearchUP", their Android browser in ~/.t3/projects/project-mobile-browser, ui/Glass.kt + Theme.kt): the "Phones, in SearchUP's style" section at the end of app.css. Round 46px glass buttons (`--glass`, `--glass-rim`, `--glass-blur`; Nothing makes them flat and solid, Pixel tonal), pill fields and switches, Notes | Tasks with a sliding highlight, 54×30 toggles. Two springs as CSS `linear()` easings worked out from SearchUP's Compose springs: `--ease-glide` (damping 0.94, stiffness 340, 0.4s) for anything that moves, `--ease-swell` (0.5, 500, 0.6s) for presses, which scale a button up (1.1) rather than down. Colours always come from the theme. Tasks' phone header has to fit back, month (short name, "Dec 2026"), arrows, Today and Calendar | Board in one row, so only Back there is a big round button. While the keyboard is up (`<html data-keyboard>`, set by android.ts from the plugin's insets) or a dialog/dropdown scrim is open, the list's bottom row and the round new-note button are hidden (user's request: they rode on top of the keyboard while writing a task). Settings stays top left on a phone (on a narrow Mac window it has to sit right of the traffic lights). The desktop and tablets got the same look at their own sizes (user's request, 2026-12-26: the "Desktop and tablets, in SearchUP's style too" section after it): glass pill toolbars, round sidebar buttons, the sliding Notes | Tasks, a round New button, pill buttons/fields/Settings sections, rounder menus and dialogs, 44×24 switches; its selectors sit in `:where(.app:not(.is-phone))` so the Nothing/Pixel looks still win.
- Phone Settings (Settings.tsx PhoneSettings): `settings: 'home'` is the list of sections (the
  desktop maps it to General); sections slide in full screen; `closeSettings()` animates out,
  `settingsBack()` is Android's back. Motion curves are --ease-* in app.css (Motion section);
  respect prefers-reduced-motion.
- Android "New note": QuickNoteTileService (Quick Settings tile) and res/xml/shortcuts.xml (icon
  long-press) open MainActivity with NEW_NOTE; NotesNativePlugin sends a retained "newNote" event
  (works from a cold start), App.tsx runs newQuickNote(). "Quick Task" the same way:
  QuickTaskTileService / quick_task shortcut → NEW_TASK → "newTask" → Tasks + newTask().
- S Pen: NotesNativePlugin listens for Samsung's com.samsung.pen.INSERT (penInsert false = taken
  out; the initial sticky one is skipped) and sends "pen"; with a note open and settings.penCanvas,
  App.tsx opens a new canvas with the pencil. Test: `adb shell am broadcast -a
  com.samsung.pen.INSERT --ez penInsert false`. Android's back button finishes an open canvas.
- README screenshots live in docs/screenshots (desktop from the NOTES_SHOTS hook with
  `--force-device-scale-factor=2`; Android from `adb exec-out screencap`), made from sample notes,
  never the user's.
- Connected Services (2026-11-22): Smart Folders with `folder.feed` filled by src/lib/feeds.ts from
  src/lib/services/*.ts (GitHub issues + PRs, Todoist API v1, Linear GraphQL, Jira Cloud
  /rest/api/3/search/jql, Google Tasks; each a `Service` in services/types.ts). Sign-ins in
  `secrets` as `<id>-token` (JSON; per device, never synced); Google Tasks has its own Google
  sign-in (google.cjs `tasks`, Android `androidTasks`) apart from Sync's. Requests go through
  `serviceFetch` (desktop main `net:service` for those hosts only, Android CapacitorHttp) because
  of CORS. Each
  item is a read-only note with `note.external` (state open/done/dropped → TaskState icons) and id
  `ext-<folderId>-<itemId>` so devices agree. Refresh on start, every 10 min, on focus, on opening
  the folder. Clear Completed moves done/dropped to Recently Deleted and lists them in
  `feed.dismissed` (they return only if reopened). Test with `window.__fakeService` (made-up
  replies, see services/net.ts), never the user's tokens.
- Canvas (src/canvas/): @excalidraw/excalidraw, lazy-loaded, over the note's card while open
  (`useCanvas`); an attachment of kind `canvas` (picture in `att`, Excalidraw JSON in `strokes`).
  Its tool bar is hidden by CSS and its tools are in our toolbar row. Fonts are copied into
  public/excalidraw by vite.config.ts (not Xiaolai). On desktop, main.cjs forwards ⌘ shortcuts to an
  open canvas (`canvas:key`, except copy/paste/cut/quit/hide/close/settings). `window.__canvas`
  for tests. Excalidraw import: src/canvas/import.ts. Its picture (src/canvas/picture.ts): a canvas
  left on plain white is saved see-through with a white outline by default (`settings.canvasBackground`
  outline/clear/white, issue #6).
- Links (issue #5): `LinkAddresses` (extensions.ts) links typed addresses TipTap's autolink misses
  (Android keyboards). Under each note, src/editor/LinkPreviews.tsx shows a card per web link
  (src/lib/linkPreview.ts: desktop main or Android CapacitorHttp, cached in localStorage); hidden
  per note with `note.linkPreviews` false (••• → Link Previews).
- Image Wand (src/lib/imagegen.ts, src/ui/ImageWand.tsx): Gemini Interactions API
  (`/v1beta/interactions`, Api-Revision 2026-05-20), the user's key in `secrets` (`gemini-key`),
  `findImage` reads the picture wherever the reply puts it. Apple's ImageCreator answers
  notSupported here, so no on-device option. Test with `window.__fakeService`.
- Recordings (2026-12-12): Record Audio puts the recording straight into the note (no dialog):
  src/editor/recording.ts keeps the microphone (one session at a time, survives switching notes)
  and the node has `rec` until it's saved; src/editor/AudioView.tsx shows it live (waves, pause,
  stop, discard), then a player with the file's waveform and a Transcript / Summary toggle
  (attrs `transcript`, `summary`, `show`; transcripts are in note.text for search). Transcribed by
  Gemini (src/lib/transcribe.ts, same `gemini-key` as Image Wand, Settings → Text → Gemini) when it
  stops. "Start Recording" (File menu, Mac Dock menu, Android Quick Settings tile
  RecordTileService + icon shortcut → START_RECORDING → "record" event) = `newRecording()`. Test
  with `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` and `window.__fakeService`.
- Tasks (2026-12-18, first beta): `tasks` collection in AppData (types.ts `Task`: title, notes,
  `date` YYYY-MM-DD, `time` HH:MM = a reminder, `repeat`, `flagged`, `priority` (shown as 1–4 tally marks, Pickers.tsx `Tally`), `labels`, `link` (tasks.ts `cleanLink`; a chip that opens it), `images` (attachment ids, synced like notes' via syncRunner `usedAttachments`; the first shows at the left of its Board card),
  `checklist`, `column`, `order`, `archived`, `done`, `noteIds` = attached notes, user's request 2026-12-26: src/ui/TaskNotes.tsx, chips that open the note (`openAttachedNote`), Attach Note in the details screen (a searchable picker), and Attach to Task in a note's menu (open tasks, `openTasks`; New Task… passes `noteIds` to `newTask`); deleted notes just drop out (`attachedNotes`)), synced like notes (`tasks:<id>` entries).
  The sidebar's top row is a Notes | Tasks switch (Sidebar.tsx `ModeSwitch`, `ui.tasks`; Notes is
  the default): Tasks turns the whole sidebar into the task list (src/ui/TaskList.tsx: search, add,
  `AllTasks` grouped by src/lib/tasks.ts `groupTasks`) and puts src/ui/Tasks.tsx in the note's
  place, with Calendar | Board (`ui.taskMode`; View → Tasks ⌘4, Dock menu). Calendar: month with
  task chips (bars in a narrow card, dots on a phone), the picked day's list under it (Today also
  lists overdue). Board (src/ui/Board.tsx, the user called it "canvas" but Canvas is the drawing
  feature): kanban columns in `settings.taskColumns` (synced; colour, card limit, one `done` column
  that ticks its cards, collapse, sort, reorder by dragging the header), labels in
  `settings.taskLabels` (Labels dialog: Board's Labels button, or Edit beside Labels in a task's details), cards dragged by pointer events (touch: long press), right-click menu,
  `openCard` details dialog (pictures, description, checklist, status, priority, labels, due, link, archive; full screen on a phone; clicking a task in the sidebar's list opens it too, on the desktop as well (user's request, 2026-12-31, TaskRow `open`), while the calendar's day list keeps the inline editor there). The scroll wheel
  outside a column scrolls the Board sideways (a column scrolls its own cards).
  Archived tasks are hidden everywhere but the Archived dialog. Ticking a repeating task moves it
  to its next day. Reminders (src/lib/reminders.ts): a task with a day and a time. Desktop: the page sends
  `upcomingReminders` to main (`reminders:set`), which fires them on an exact timer (hidden windows
  are throttled), again on resume, keeps what went off in userData/reminded.json, click → "tasks"
  command with the day; Settings → Tasks → Send a Test (`reminders:test`). Android schedules them
  with @capacitor/local-notifications as exact alarms (USE_EXACT_ALARM in the manifest, else the
  plugin opens the Alarms & reminders settings on every schedule). Alarm (`task.alarm`, user's request 2026-12-25): a switch at the top of the Remind Me dropdown (Pickers.tsx TimeMenu `onAlarm`); the reminder rings public/sounds/alarm.mp3 (made with ffmpeg for Notes, 30 s rising beeps; copy in android/app/src/main/res/raw/task_alarm.mp3). Desktop: main.cjs `alarm()` tells the main window to loop it (src/lib/alarm.ts, stops after 2 min) until the notification is clicked/closed/Stop (Mac), or Notes is focused. Android: Notes rings them itself like a clock app (Beta 1 used a notification channel's sound with USAGE_ALARM; it worked on the emulator but the user's Samsung stayed silent): reminders.ts sends alarm tasks to NotesNativePlugin `setAlarms` instead of the notifications plugin → TaskAlarms.java (AlarmManager.setAlarmClock, list kept in prefs, set again on boot by AlarmReceiver) → AlarmService.java (foreground service, mediaPlayback: MediaPlayer looping res/raw/task_alarm.mp3 on USAGE_ALARM + vibration, notification with Stop on channel `task-alarm-ringing`; tapping it = OPEN_DAY → "openDay" → Tasks on that day; stops after 2 min). Test on the emulator: `dumpsys audio` shows the MediaPlayer with usage=USAGE_ALARM; `dumpsys alarm` the RING_ALARM. Settings → Tasks → Test Alarm.
- Tasks in Google Calendar (user's request, 2026-12-30), Android only and always on (user's request: no switch). Notes asks for the calendar permission once, 2.5 s after start (`settings.googleCalendarAsked`, per device); Settings → Tasks → Google Calendar shows where they go (`googleCalendarId`/`Name`, per device; a picker with more than one Google account), Update Now, Allow when the permission is off, and Use This Device. Only one device writes (`settings.calendarDevice` = its localStorage `notes-device` id, synced): the first to run with the permission takes it, and a device that loses it clears its own events, so two Android devices don't double them. Notes writes dated, open, unarchived tasks as events straight into the phone's main Google calendar through Android's calendar provider (CalendarSync.java via NotesNativePlugin `calendarAccess`/`calendars`/`syncCalendar`/`clearCalendar`, READ/WRITE_CALENDAR), and the phone's own Google account sync takes them to Google Calendar everywhere, so there's no Google sign-in or OAuth verification. One way. src/lib/calendarEvents.ts decides (pure, tests/calendar.test.ts: with a time = a 30-minute event in local time, else all day as UTC midnights; no event reminders, Notes sends its own); src/lib/calendar.ts runs it (at start, on resume, and 0.3 s after task changes); after any change CalendarSync `syncNow` asks Android for an expedited manual sync of that calendar's account (ContentResolver.requestSync), since the Google account's own sync can take minutes to upload (the user found it slow). CalendarSync keeps { task id: event id, signature } in prefs and marks events CUSTOM_APP_URI deltanotes://task/<id>: changed tasks update their event, gone ones are deleted, an event deleted in Calendar stays deleted until its task changes. Test on the emulator with a stand-in Google calendar: `adb shell content insert --uri "content://com.android.calendar/calendars?caller_is_syncadapter=true\&account_name=tester@example.com\&account_type=com.google"` with account_name/account_type/name/calendar_displayName/ownerAccount binds and calendar_access_level:i:700, then `content query --uri content://com.android.calendar/events`.
- Google Tasks (2026-12-18; switched OFF for now by `GOOGLE_TASKS` in src/lib/flags.ts, user's request, until Google verifies the `tasks` scope: hides it in Settings → Tasks and Connected Services and stops its sync; the code stays. Settings → Tasks; Google Calendar shows Google Tasks itself, so the
  user dropped a separate Calendar sync): src/lib/gsyncPlan.ts decides (pure,
  tests/gsync.test.ts), src/lib/gsync.ts runs it (4 s after task changes, every 5 min, on focus).
  Own sign-in per device (google.cjs `taskSync`, Android `androidTaskSync`; scope `tasks`), shared with Connected Services' Google Tasks folders (services/gtasks.ts uses it when signed in, and signs in with it; signing out of either keeps it while the other uses it). Both
  ways with a "Delta Notes" list (`settings.googleTasksList`, synced): `task.google` {id, at}, the
  side changed since `at` wins; Google keeps title/notes/day/done only. Deleting a linked task lists
  its Google id in `settings.googleGone` (synced) until a device deletes it there. Test with
  `window.__fakeService` (`__notes.gsync.sync()`). Needs the Tasks API on in project notes-515500.
- New Task (2026-12-18): src/ui/QuickTask.tsx `TaskForm` (title, notes, flag; a button with a
  dropdown each for date — round `MiniCalendar`, not the system picker — reminder, repeat,
  priority, labels). Task titles (this form, card details, the inline editor) are src/ui/TitleField.tsx: a one-line title that wraps and grows downwards (user's request: long titles were cut off on a phone); Return submits. Every day/time field in the app uses src/ui/Pickers.tsx (`DateField`,
  `TimeField`, `Drop`, `DateMenu`, `TimeMenu`) (on a phone `Drop` is a card centred in the visible screen over a scrim, and puts the keyboard away; a tap outside a dropdown closes only the dropdown, never the dialog under it: the scrim closes it on click, and on desktop the dialog backdrop's next mousedown/click is swallowed — user's request, reminders kept closing the task), and Status/Repeat use its `SelectField` /
  `RepeatField`; no `<input type="date">` or `<select>` in Tasks (system popups are square and
  can't be styled). `newTask()` opens it as a dialog: the big button at the bottom of
  the sidebar (Sidebar.tsx `NewButton`, New Note in Notes / New Task in Tasks; a phone's
  `phone-fab` is the same) and ⌘N in Tasks. ⌃⌘T (Ctrl+Alt+T; `global:quick-task`) from anywhere
  opens it as the Quick Task panel (Spotlight-like; it grows to fit a dropdown, `task:resize`): main.cjs `createTaskWin`, the page with #task, data kept like
  the floating note's (windows.ts; isFloat covers it), hides on blur/Esc/add. Test hook steps
  "task:show", "task!<js>", shot names starting "task".
- Commands: the native menu (main.cjs `buildMenu`) sends names to `src/ui/commands.ts`; in a
  plain browser App.tsx maps shortcuts to the same names.
- Importers (`src/import/`): each app's export format → HTML run through the editor's schema
  (`toNoteHtml`), pictures saved as attachments. Apple Notes is read with JXA via `osascript`.
  Samsung Notes .sdocx: `src/import/sdocx.ts` reads note.note's rich text (checklists, lists,
  indent, headings, bold/links; layout learned from github.com/twangodev/sdocx, which is GPL, so
  read, never copied); the old UTF-16 text scrape is only a fallback. Lines starting ☐/☑/[ ]/[x]
  in any import become checklists (common.ts `symbolChecklists`).

## Before finishing a change

`npm run typecheck`, `npm test`, then `npx vite build` and screenshots: in desktop/,
`NOTES_SHOTS=<dir> NOTES_SHOT_STEPS='[["name","!js…","Click text","@Title","wait500"],…]'
./node_modules/.bin/electron . --user-data-dir=<scratch>` (`window.__notes` has the stores,
`run(command)`, the editor ref, importFiles and lock). `NOTES_SHOT_REAL=1` captures the real
window (shows the see-through sidebar).
