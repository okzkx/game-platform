export type ThemeId = 'light' | 'dark' | 'warm_beige';

export type MainView = 'workbench' | 'design' | 'manage' | 'hall' | 'monitor' | 'prompt_guide';

export type ProjectTab = 'idea' | 'prompts' | 'dev' | 'play' | 'records';

export type GameSourceKind = 'builtin' | 'local_dir' | 'local_html' | 'web_url' | 'design_only';

export type SidebarFilter =
  | 'all'
  | 'active'
  | 'favorite'
  | 'builtin'
  | 'local'
  | 'web_url'
  | 'design_only';

export type SidebarSort = 'default' | 'active_first' | 'recent' | 'play_time' | 'name_asc';

export interface ControlHint {
  key: string;
  action: string;
}

export interface GameEntry {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  sourceKind: GameSourceKind;
  category: string;
  tags: string[];
  engineTags: string[];
  rootPath: string;
  entryFile: string;
  coverPath?: string | null;
  coverDataUrl?: string | null;
  author: string;
  version: string;
  accentColor: string;
  controls: ControlHint[];
  pinned: boolean;
  favorite: boolean;
  addedAt: number;
  lastPlayedAt?: number | null;
  playCount: number;
  totalPlaySeconds: number;
  bestScore?: number | null;
  designOriginId?: string | null;
}

export interface GameCollection {
  id: string;
  name: string;
  description: string;
  gameIds: string[];
  createdAt: number;
}

export interface GameRegistryData {
  version: number;
  categories: string[];
  games: GameEntry[];
  collections: GameCollection[];
}

export interface ScoreRecord {
  id: string;
  score: number;
  label: string;
  meta: unknown;
  achievedAt: number;
}

export interface GameSaveEnvelope {
  gameId: string;
  updatedAt: number;
  state: unknown;
  highScores: ScoreRecord[];
}

export type GameDesignSource = 'empty' | 'saved' | 'builtin_seed' | 'local_seed';

export interface GameDesignPrompts {
  ideaBrief: string;
  promptTechniqueNotes: string;
  gameplayPrompt: string;
  artAssetPrompt: string;
  uiHudPrompt: string;
  audioSoundscapePrompt: string;
  techPlatformPrompt: string;
}

export interface GameDesignDoc extends GameDesignPrompts {
  gameId: string;
  updatedAt: number;
  source: GameDesignSource;
}

export const EMPTY_DESIGN_PROMPTS: GameDesignPrompts = {
  ideaBrief: '',
  promptTechniqueNotes: '',
  gameplayPrompt: '',
  artAssetPrompt: '',
  uiHudPrompt: '',
  audioSoundscapePrompt: '',
  techPlatformPrompt: '',
};

export type GameFileCategory = 'code' | 'art' | 'doc' | 'other';

export interface GameFileEntry {
  relPath: string;
  name: string;
  category: GameFileCategory;
  sizeBytes: number;
  isEntry: boolean;
  isImage: boolean;
}

export interface GameFilesListing {
  gameId: string;
  sourceKind: GameSourceKind;
  rootPath: string;
  entryFile: string;
  readable: boolean;
  totalFiles: number;
  totalBytes: number;
  truncated: boolean;
  files: GameFileEntry[];
}

/** 单条提示词规范的约束级别（硬红线 / 反模式避坑 / 核心提质）。 */
export type PromptRulePriority = 'must' | 'pitfall' | 'quality';

/** 提示词规范适用的设计板块落点。 */
export type PromptTargetSection =
  | 'all'
  | 'idea'
  | 'gameplay'
  | 'art'
  | 'ui_hud'
  | 'audio'
  | 'tech';

/** 规范大章节元信息。 */
export interface PromptGuideChapter {
  id: string;
  indexLabel: string;
  title: string;
  subtitle: string;
  principle: string;
}

/** 单条内置或自沉淀的提示词编写规律（含正反对比、案例印证与即拷片段）。 */
export interface PromptGuideRule {
  id: string;
  chapterId: string;
  code: string;
  title: string;
  priority: PromptRulePriority;
  targetSection: PromptTargetSection;
  summary: string;
  badPrompt: string;
  goodPrompt: string;
  whyItWorks: string;
  caseEvidence: string;
  copySnippet: string;
  tags: string[];
  builtin: boolean;
  updatedAt: number;
}

/** 可一键复制到提示词工坊的高价值标准模板块。 */
export interface PromptGuideTemplate {
  id: string;
  title: string;
  badge: string;
  targetSection: PromptTargetSection;
  description: string;
  content: string;
}

/** 提示词发稿前自检清单项。 */
export interface PromptChecklistItem {
  id: string;
  indexLabel: string;
  title: string;
  detail: string;
  targetSection: PromptTargetSection;
}

/** 新增或编辑用户自沉淀规则的提交载荷。 */
export interface CustomPromptRuleInput {
  id?: string | null;
  chapterId: string;
  title: string;
  priority: PromptRulePriority;
  targetSection: PromptTargetSection;
  summary: string;
  badPrompt: string;
  goodPrompt: string;
  whyItWorks: string;
  caseEvidence: string;
  copySnippet: string;
  tags: string[];
}

/** 完整的提示词开发规范文档（内置正本 + 自沉淀规则 + 模板 + 自检清单）。 */
export interface PromptGuideDoc {
  version: string;
  updatedAt: string;
  sourceSummary: string;
  chapters: PromptGuideChapter[];
  builtinRules: PromptGuideRule[];
  customRules: PromptGuideRule[];
  templates: PromptGuideTemplate[];
  checklist: PromptChecklistItem[];
}

export interface ScreenshotEntry {
  id: string;
  gameId: string;
  gameName: string;
  fileName: string;
  filePath: string;
  createdAt: number;
  sizeBytes: number;
}

export interface GameReadmeDto {
  found: boolean;
  fileName?: string | null;
  filePath?: string | null;
  content: string;
  truncated: boolean;
  modifiedAt?: number | null;
  isPlainText: boolean;
}

export interface GameReadmeAssetDto {
  found: boolean;
  mime: string;
  dataUrl: string;
}

export interface DetectedGameCandidate {
  name: string;
  subtitle: string;
  description: string;
  sourceKind: GameSourceKind;
  category: string;
  tags: string[];
  engineTags: string[];
  rootPath: string;
  entryFile: string;
  coverPath?: string | null;
  hasManifest: boolean;
  hasReadme: boolean;
  author: string;
  version: string;
  accentColor: string;
  controls: ControlHint[];
  warnings: string[];
}

export interface AddGameResult {
  game: GameEntry;
  registry: GameRegistryData;
  deduplicated: boolean;
}

export interface BatchAddGamesResult {
  addedCount: number;
  skippedCount: number;
  failed: string[];
  registry: GameRegistryData;
}

export interface GamePreferences {
  theme: ThemeId;
  uiZoom: number;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  windowX?: number | null;
  windowY?: number | null;
  windowWidth: number;
  windowHeight: number;
  maximized: boolean;
  activeView: MainView;
  activeProjectTab: ProjectTab;
  selectedGameId?: string | null;
  sidebarFilter: SidebarFilter;
  sidebarSort: SidebarSort;
  clickDirectPlay: boolean;
  autoPauseOnSwitch: boolean;
  webglKeepaliveLimit: number;
  defaultVolume: number;
  defaultMuted: boolean;
  showFpsOverlay: boolean;
  minimizeToTray: boolean;
}

export interface BootstrapPayload {
  version: string;
  dataDir: string;
  registry: GameRegistryData;
  preferences: GamePreferences;
  recoveredFromBackup: boolean;
  openSettingsOnBoot: boolean;
  autoPlayGameId?: string | null;
  initialView?: string | null;
  assetBaseUrl?: string | null;
}

/** 单个活跃/保活 WebGL 游戏实例的前端运行态摘要 */
export interface ActiveGameInstance {
  gameId: string;
  gameName: string;
  status: 'playing' | 'paused';
  fps: number;
  frameMs: number;
  drawCalls?: number;
  startedAt: number;
  lastActiveAt: number;
  muted: boolean;
  volume: number;
}

export const MIN_UI_ZOOM = 0.8;
export const MAX_UI_ZOOM = 1.5;
export const DEFAULT_UI_ZOOM = 1.0;
export const UI_ZOOM_STEP = 0.1;
export const UI_ZOOM_PRESETS = [0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5] as const;

export const DEFAULT_PREFERENCES: GamePreferences = {
  theme: 'light',
  uiZoom: DEFAULT_UI_ZOOM,
  sidebarWidth: 292,
  sidebarCollapsed: false,
  windowX: null,
  windowY: null,
  windowWidth: 1320,
  windowHeight: 840,
  maximized: false,
  activeView: 'workbench',
  activeProjectTab: 'dev',
  selectedGameId: null,
  sidebarFilter: 'all',
  sidebarSort: 'default',
  clickDirectPlay: false,
  autoPauseOnSwitch: true,
  webglKeepaliveLimit: 3,
  defaultVolume: 0.75,
  defaultMuted: false,
  showFpsOverlay: true,
  minimizeToTray: false,
};

export function clampUiZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_UI_ZOOM;
  return Math.round(Math.max(MIN_UI_ZOOM, Math.min(MAX_UI_ZOOM, zoom)) * 100) / 100;
}

export function themeLabel(theme: ThemeId): string {
  switch (theme) {
    case 'light':
      return '暖纸浅色';
    case 'dark':
      return '深色模式';
    case 'warm_beige':
      return '米黄羊皮纸';
  }
}

export function isPlayableGame(game: Pick<GameEntry, 'sourceKind'>): boolean {
  return game.sourceKind !== 'design_only';
}

export function sourceKindLabel(kind: GameSourceKind): string {
  switch (kind) {
    case 'builtin':
      return '内置 3D';
    case 'local_dir':
      return '本地目录';
    case 'local_html':
      return '单文件 HTML';
    case 'web_url':
      return 'Web URL';
    case 'design_only':
      return '设计构想';
  }
}

export function designSourceLabel(source: GameDesignSource): string {
  switch (source) {
    case 'saved':
      return '已独立保存';
    case 'builtin_seed':
      return '内置示例稿';
    case 'local_seed':
      return '本地初始稿';
    case 'empty':
      return '尚未填写';
  }
}

export function formatPlayDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 分钟';
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} 小时 ${remMins} 分` : `${hours} 小时`;
}

export function formatScore(score?: number | null): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return '—';
  return score.toLocaleString('zh-CN');
}

export function projectTabLabel(tab: ProjectTab): string {
  switch (tab) {
    case 'idea':
      return '01 创意先行';
    case 'prompts':
      return '02 提示词工坊';
    case 'dev':
      return '03 AI 开发';
    case 'play':
      return '04 运行游玩';
    case 'records':
      return '05 数据记录';
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/** 返回提示词规范约束级别的中文展示标签。 */
export function promptRulePriorityLabel(priority: PromptRulePriority): string {
  switch (priority) {
    case 'must':
      return '硬红线';
    case 'pitfall':
      return '反模式避坑';
    case 'quality':
      return '核心提质';
  }
}

/** 返回提示词规范适用板块的中文展示标签。 */
export function promptTargetSectionLabel(section: PromptTargetSection): string {
  switch (section) {
    case 'all':
      return '全局通用';
    case 'idea':
      return '00 创意先行';
    case 'gameplay':
      return '01 玩法提示词';
    case 'art':
      return '02 美术资产';
    case 'ui_hud':
      return '03 UI / HUD';
    case 'audio':
      return '04 音频声景';
    case 'tech':
      return '05 技术工程';
  }
}
