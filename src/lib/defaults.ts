import { DEFAULT_FOLDER, QUICK_NOTES, WEB_SUMMARIES, type AppData, type Folder, type Note, type Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  appearance: 'system',
  theme: 'lavender',
  sortBy: 'edited',
  sortDir: 'desc',
  groupByDate: true,
  view: 'list',
  startWith: 'title',
  sortChecked: false,
  paper: 'none',
  mathResults: 'suggest',
  fontFamily: 'inter',
  fontSize: 15,
  lineHeight: 1.45,
  tags: true,
  checkUpdates: true,
  taskColumns: [
    { id: 'todo', name: 'To Do', color: 'blue' },
    { id: 'doing', name: 'In Progress', color: 'orange' },
    { id: 'done', name: 'Done', color: 'green', done: true }
  ],
  taskLabels: [
    { id: 'work', name: 'Work', color: 'blue' },
    { id: 'personal', name: 'Personal', color: 'green' },
    { id: 'idea', name: 'Idea', color: 'purple' }
  ],
  betaUpdates: false,
  googleTasks: false,
  googleCalendar: false,
  googleGone: [],
  translucent: true,
  quickNoteShortcut: true,
  shortcuts: {},
  spellcheck: true,
  touchId: false,
  sidebarWidth: 300,
  listWidth: 290,
  sidebarHidden: false,
  collapsedFolders: [],
  foldersCollapsed: false,
  titleEngine: 'auto',
  penCanvas: true,
  canvasBackground: 'outline',
  imageModel: 'gemini-nano-banana-2.1',
  imageStyle: 'illustration'
}

export const systemFolders = (now = Date.now()): Folder[] => [
  { id: QUICK_NOTES, name: 'Quick Notes', createdAt: now, order: -2 },
  { id: DEFAULT_FOLDER, name: 'Notes', createdAt: now, order: -1 }
]

/** Notes' own places: in the switcher's menu, never a pinned tile, and not renamed or deleted. */
export const isSystemFolder = (id: string): boolean => id === QUICK_NOTES || id === DEFAULT_FOLDER || id === WEB_SUMMARIES

const WELCOME = `<p>Notes keeps your thoughts, lists and pictures together, and syncs them with your Google account.</p>
<h2>Make it yours</h2>
<p>Use the <strong>Aa</strong> button for a <strong>Title</strong>, <strong>Heading</strong>, <strong>Subheading</strong>, <code>Monostyled</code> text, lists and block quotes — or <strong>bold</strong>, <em>italic</em>, <u>underline</u>, <s>strikethrough</s> and <mark data-color="yellow">highlights</mark>.</p>
<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Make a checklist</p></li><li data-type="taskItem" data-checked="false"><p>Add a table, a sketch, a recording or a picture</p></li><li data-type="taskItem" data-checked="false"><p>Tag notes with #ideas and find them in the sidebar</p></li></ul>
<h3>Math Notes</h3>
<p>Type an expression and an equals sign:</p>
<p>rent = 1200</p>
<p>rent * 12 =</p>
<blockquote><p>Settings has themes, Google Sync, importing from Apple Notes, Notion, Evernote, Google Keep and more.</p></blockquote>`

export function welcomeNote(now = Date.now()): Note {
  return {
    id: `welcome-${now.toString(36)}`,
    folderId: DEFAULT_FOLDER,
    html: WELCOME,
    name: 'Welcome to Notes',
    text: '',
    title: 'Welcome to Notes',
    createdAt: now,
    updatedAt: now,
    pinned: false,
    tags: ['ideas'],
    attachments: [],
    hasChecklist: true
  }
}

export const emptyData = (): AppData => ({ version: 1, folders: systemFolders(), notes: [], tasks: [], settings: { ...DEFAULT_SETTINGS } })

export const uid = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
