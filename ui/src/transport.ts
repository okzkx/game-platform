import { invoke } from '@tauri-apps/api/core';
import {
  MOCK_PROMPT_CHAPTER_IDS,
  createMockPromptGuideBase,
  renderMockPromptGuideMarkdown,
} from './promptGuideMockData';
import {
  DEFAULT_PREFERENCES,
  EMPTY_DESIGN_PROMPTS,
  type AddGameResult,
  type BatchAddGamesResult,
  type BootstrapPayload,
  type CustomPromptRuleInput,
  type DetectedGameCandidate,
  type GameCollection,
  type GameDesignDoc,
  type GameDesignPrompts,
  type GameEntry,
  type GameFilesListing,
  type GamePreferences,
  type GameReadmeAssetDto,
  type GameReadmeDto,
  type GameRegistryData,
  type GameSaveEnvelope,
  type PromptGuideDoc,
  type PromptGuideRule,
  type ScreenshotEntry,
} from './types';

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

/**
 * 统一跨端通信收口层（前端唯一允许调用 `@tauri-apps/api/core` 的业务入口）。
 */
export interface GamePlatformTransport {
  bootstrap(): Promise<BootstrapPayload>;
  listRegistry(): Promise<GameRegistryData>;
  detectPath(path: string): Promise<DetectedGameCandidate>;
  detectUrl(url: string, customName?: string | null): Promise<DetectedGameCandidate>;
  scanParentDir(parentDir: string): Promise<DetectedGameCandidate[]>;
  addGameFromPath(
    path: string,
    customName?: string | null,
    category?: string | null,
  ): Promise<AddGameResult>;
  addGameFromUrl(
    url: string,
    customName?: string | null,
    category?: string | null,
  ): Promise<AddGameResult>;
  addGamesBatch(paths: string[], category?: string | null): Promise<BatchAddGamesResult>;
  updateGame(entry: GameEntry): Promise<GameRegistryData>;
  removeGame(gameId: string): Promise<GameRegistryData>;
  togglePin(gameId: string): Promise<GameRegistryData>;
  toggleFavorite(gameId: string): Promise<GameRegistryData>;
  addCategory(categoryName: string): Promise<GameRegistryData>;
  upsertCollection(collection: GameCollection): Promise<GameRegistryData>;
  removeCollection(collectionId: string): Promise<GameRegistryData>;
  getGameReadme(gameId: string): Promise<GameReadmeDto>;
  readGameReadmeAsset(gameId: string, relativeSrc: string): Promise<GameReadmeAssetDto>;
  getPreferences(): Promise<GamePreferences>;
  savePreferences(prefs: GamePreferences): Promise<GamePreferences>;
  getGameSave(gameId: string): Promise<GameSaveEnvelope>;
  saveGameState(gameId: string, data: unknown): Promise<GameSaveEnvelope>;
  clearGameState(gameId: string): Promise<GameSaveEnvelope>;
  submitScore(
    gameId: string,
    score: number,
    label?: string,
    meta?: unknown,
  ): Promise<GameSaveEnvelope>;
  recordPlaySession(
    gameId: string,
    addedSeconds: number,
    incrementCount: boolean,
  ): Promise<GameRegistryData>;
  openInExplorer(path: string): Promise<void>;
  saveScreenshot(gameId: string, dataUrl: string): Promise<ScreenshotEntry>;
  listScreenshots(): Promise<ScreenshotEntry[]>;
  readScreenshotDataUrl(fileName: string): Promise<string>;
  deleteScreenshot(screenshotId: string): Promise<ScreenshotEntry[]>;
  createGameTemplate(
    parentDir: string,
    gameName: string,
    slug?: string | null,
  ): Promise<AddGameResult>;
  getGameDesign(gameId: string): Promise<GameDesignDoc>;
  saveGameDesign(gameId: string, prompts: GameDesignPrompts): Promise<GameDesignDoc>;
  createDesignIdea(
    name: string,
    subtitle?: string | null,
    category?: string | null,
    prompts?: Partial<GameDesignPrompts> | null,
  ): Promise<AddGameResult>;
  linkDesignSource(gameId: string, target: string): Promise<AddGameResult>;
  listGameFiles(gameId: string): Promise<GameFilesListing>;
  mergeDesignIdea(ideaGameId: string, targetGameId: string): Promise<AddGameResult>;
  getPromptGuide(): Promise<PromptGuideDoc>;
  upsertCustomPromptRule(rule: CustomPromptRuleInput): Promise<PromptGuideDoc>;
  deleteCustomPromptRule(ruleId: string): Promise<PromptGuideDoc>;
  exportPromptGuideMarkdown(): Promise<string>;
  getGameStageUrl(game: GameEntry, nonce: number): string;
}

class TauriGameTransport implements GamePlatformTransport {
  bootstrap(): Promise<BootstrapPayload> {
    return invoke<BootstrapPayload>('game_bootstrap');
  }

  listRegistry(): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('game_list_registry');
  }

  detectPath(path: string): Promise<DetectedGameCandidate> {
    return invoke<DetectedGameCandidate>('game_detect_path', { path });
  }

  detectUrl(url: string, customName?: string | null): Promise<DetectedGameCandidate> {
    return invoke<DetectedGameCandidate>('game_detect_url', {
      url,
      customName: customName ?? null,
    });
  }

  scanParentDir(parentDir: string): Promise<DetectedGameCandidate[]> {
    return invoke<DetectedGameCandidate[]>('game_scan_parent_dir', { parentDir });
  }

  addGameFromPath(
    path: string,
    customName?: string | null,
    category?: string | null,
  ): Promise<AddGameResult> {
    return invoke<AddGameResult>('game_add_from_path', {
      path,
      customName: customName ?? null,
      category: category ?? null,
    });
  }

  addGameFromUrl(
    url: string,
    customName?: string | null,
    category?: string | null,
  ): Promise<AddGameResult> {
    return invoke<AddGameResult>('game_add_from_url', {
      url,
      customName: customName ?? null,
      category: category ?? null,
    });
  }

  addGamesBatch(paths: string[], category?: string | null): Promise<BatchAddGamesResult> {
    return invoke<BatchAddGamesResult>('game_add_batch', {
      paths,
      category: category ?? null,
    });
  }

  updateGame(entry: GameEntry): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('game_update', { entry });
  }

  removeGame(gameId: string): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('game_remove', { gameId });
  }

  togglePin(gameId: string): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('game_toggle_pin', { gameId });
  }

  toggleFavorite(gameId: string): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('game_toggle_favorite', { gameId });
  }

  addCategory(categoryName: string): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('game_add_category', { categoryName });
  }

  upsertCollection(collection: GameCollection): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('collection_upsert', { collection });
  }

  removeCollection(collectionId: string): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('collection_remove', { collectionId });
  }

  getGameReadme(gameId: string): Promise<GameReadmeDto> {
    return invoke<GameReadmeDto>('game_get_readme', { gameId });
  }

  readGameReadmeAsset(gameId: string, relativeSrc: string): Promise<GameReadmeAssetDto> {
    return invoke<GameReadmeAssetDto>('game_read_readme_asset', { gameId, relativeSrc });
  }

  getPreferences(): Promise<GamePreferences> {
    return invoke<GamePreferences>('game_get_preferences');
  }

  savePreferences(prefs: GamePreferences): Promise<GamePreferences> {
    return invoke<GamePreferences>('game_save_preferences', { prefs });
  }

  getGameSave(gameId: string): Promise<GameSaveEnvelope> {
    return invoke<GameSaveEnvelope>('game_get_save', { gameId });
  }

  saveGameState(gameId: string, data: unknown): Promise<GameSaveEnvelope> {
    return invoke<GameSaveEnvelope>('game_save_state', { gameId, data });
  }

  clearGameState(gameId: string): Promise<GameSaveEnvelope> {
    return invoke<GameSaveEnvelope>('game_clear_state', { gameId });
  }

  submitScore(
    gameId: string,
    score: number,
    label?: string,
    meta?: unknown,
  ): Promise<GameSaveEnvelope> {
    return invoke<GameSaveEnvelope>('game_submit_score', {
      gameId,
      score,
      label: label ?? null,
      meta: meta ?? null,
    });
  }

  recordPlaySession(
    gameId: string,
    addedSeconds: number,
    incrementCount: boolean,
  ): Promise<GameRegistryData> {
    return invoke<GameRegistryData>('game_record_play_session', {
      gameId,
      addedSeconds,
      incrementCount,
    });
  }

  openInExplorer(path: string): Promise<void> {
    return invoke<void>('game_open_in_explorer', { path });
  }

  saveScreenshot(gameId: string, dataUrl: string): Promise<ScreenshotEntry> {
    return invoke<ScreenshotEntry>('game_save_screenshot', { gameId, dataUrl });
  }

  listScreenshots(): Promise<ScreenshotEntry[]> {
    return invoke<ScreenshotEntry[]>('game_list_screenshots');
  }

  readScreenshotDataUrl(fileName: string): Promise<string> {
    return invoke<string>('game_read_screenshot', { fileName });
  }

  deleteScreenshot(screenshotId: string): Promise<ScreenshotEntry[]> {
    return invoke<ScreenshotEntry[]>('game_delete_screenshot', { screenshotId });
  }

  createGameTemplate(
    parentDir: string,
    gameName: string,
    slug?: string | null,
  ): Promise<AddGameResult> {
    return invoke<AddGameResult>('game_create_template', {
      parentDir,
      gameName,
      slug: slug ?? null,
    });
  }

  getGameDesign(gameId: string): Promise<GameDesignDoc> {
    return invoke<GameDesignDoc>('game_get_design', { gameId });
  }

  saveGameDesign(gameId: string, prompts: GameDesignPrompts): Promise<GameDesignDoc> {
    return invoke<GameDesignDoc>('game_save_design', {
      gameId,
      ideaBrief: prompts.ideaBrief,
      promptTechniqueNotes: prompts.promptTechniqueNotes,
      gameplayPrompt: prompts.gameplayPrompt,
      artAssetPrompt: prompts.artAssetPrompt,
      uiHudPrompt: prompts.uiHudPrompt,
      audioSoundscapePrompt: prompts.audioSoundscapePrompt,
      techPlatformPrompt: prompts.techPlatformPrompt,
    });
  }

  createDesignIdea(
    name: string,
    subtitle?: string | null,
    category?: string | null,
    prompts?: Partial<GameDesignPrompts> | null,
  ): Promise<AddGameResult> {
    return invoke<AddGameResult>('game_create_design_idea', {
      name,
      subtitle: subtitle ?? null,
      category: category ?? null,
      ideaBrief: prompts?.ideaBrief ?? null,
      promptTechniqueNotes: prompts?.promptTechniqueNotes ?? null,
      gameplayPrompt: prompts?.gameplayPrompt ?? null,
      artAssetPrompt: prompts?.artAssetPrompt ?? null,
      uiHudPrompt: prompts?.uiHudPrompt ?? null,
      audioSoundscapePrompt: prompts?.audioSoundscapePrompt ?? null,
      techPlatformPrompt: prompts?.techPlatformPrompt ?? null,
    });
  }

  linkDesignSource(gameId: string, target: string): Promise<AddGameResult> {
    return invoke<AddGameResult>('game_link_design_source', { gameId, target });
  }

  listGameFiles(gameId: string): Promise<GameFilesListing> {
    return invoke<GameFilesListing>('game_list_files', { gameId });
  }

  mergeDesignIdea(ideaGameId: string, targetGameId: string): Promise<AddGameResult> {
    return invoke<AddGameResult>('game_merge_design_idea', { ideaGameId, targetGameId });
  }

  getPromptGuide(): Promise<PromptGuideDoc> {
    return invoke<PromptGuideDoc>('game_get_prompt_guide');
  }

  upsertCustomPromptRule(rule: CustomPromptRuleInput): Promise<PromptGuideDoc> {
    return invoke<PromptGuideDoc>('game_upsert_prompt_rule', { rule });
  }

  deleteCustomPromptRule(ruleId: string): Promise<PromptGuideDoc> {
    return invoke<PromptGuideDoc>('game_delete_prompt_rule', { ruleId });
  }

  exportPromptGuideMarkdown(): Promise<string> {
    return invoke<string>('game_export_prompt_guide_markdown');
  }

  getGameStageUrl(game: GameEntry, nonce: number): string {
    if (game.sourceKind === 'design_only') {
      return 'about:blank';
    }
    if (game.sourceKind === 'web_url') {
      return game.entryFile;
    }
    const entry = (game.entryFile || 'index.html').replace(/^\/+/, '');
    return `http://game-asset.localhost/game/${encodeURIComponent(game.id)}/${entry}?v=${nonce}`;
  }
}

/** 浏览器/单测环境内存回退传输实现 */
export class MockGameTransport implements GamePlatformTransport {
  private registry: GameRegistryData = {
    version: 1,
    categories: ['动作跑酷', '节奏堆叠', '弹球街机', '物理益智', '3D 创意', '自研本地'],
    games: [],
    collections: [],
  };
  private prefs: GamePreferences = { ...DEFAULT_PREFERENCES };
  private saves = new Map<string, GameSaveEnvelope>();
  private designs = new Map<string, GameDesignDoc>();
  private screenshots: ScreenshotEntry[] = [];
  private screenshotData = new Map<string, string>();
  private customPromptRules: PromptGuideRule[] = [];

  async bootstrap(): Promise<BootstrapPayload> {
    return {
      version: '0.1.0',
      dataDir: '%LOCALAPPDATA%\\game-platform',
      registry: structuredClone(this.registry),
      preferences: { ...this.prefs },
      recoveredFromBackup: false,
      openSettingsOnBoot: false,
      autoPlayGameId: null,
      initialView: null,
    };
  }

  async listRegistry(): Promise<GameRegistryData> {
    return structuredClone(this.registry);
  }

  async detectPath(path: string): Promise<DetectedGameCandidate> {
    const name = path.split(/[/\\]/).filter(Boolean).pop() || '演示 3D 游戏';
    return {
      name,
      subtitle: '本地 Three.js 3D 小游戏',
      description: `预览探测结果：${path}`,
      sourceKind: path.toLowerCase().endsWith('.html') ? 'local_html' : 'local_dir',
      category: '自研本地',
      tags: ['Three.js'],
      engineTags: ['Three.js', 'WebGL', 'ES Module'],
      rootPath: path,
      entryFile: 'index.html',
      coverPath: null,
      hasManifest: false,
      hasReadme: false,
      author: '本地自研',
      version: '1.0.0',
      accentColor: '#1b568e',
      controls: [],
      warnings: [],
    };
  }

  async detectUrl(url: string, customName?: string | null): Promise<DetectedGameCandidate> {
    return {
      name: customName?.trim() || '在线 Web 游戏',
      subtitle: '在线纯 Web 小游戏',
      description: url,
      sourceKind: 'web_url',
      category: '3D 创意',
      tags: ['Web URL'],
      engineTags: ['Web URL'],
      rootPath: url,
      entryFile: url,
      coverPath: null,
      hasManifest: false,
      hasReadme: false,
      author: 'Web',
      version: 'live',
      accentColor: '#0c6b9a',
      controls: [],
      warnings: [],
    };
  }

  async scanParentDir(): Promise<DetectedGameCandidate[]> {
    return [];
  }

  async addGameFromPath(
    path: string,
    customName?: string | null,
    category?: string | null,
  ): Promise<AddGameResult> {
    const cand = await this.detectPath(path);
    const id = `game_${this.registry.games.length + 1}`;
    const entry: GameEntry = {
      id,
      name: customName?.trim() || cand.name,
      subtitle: cand.subtitle,
      description: cand.description,
      sourceKind: cand.sourceKind,
      category: category?.trim() || cand.category,
      tags: cand.tags,
      engineTags: cand.engineTags,
      rootPath: cand.rootPath,
      entryFile: cand.entryFile,
      coverPath: null,
      coverDataUrl: null,
      author: cand.author,
      version: cand.version,
      accentColor: cand.accentColor,
      controls: cand.controls,
      pinned: false,
      favorite: false,
      addedAt: Math.floor(Date.now() / 1000),
      lastPlayedAt: null,
      playCount: 0,
      totalPlaySeconds: 0,
      bestScore: null,
    };
    this.registry.games.push(entry);
    return { game: entry, registry: structuredClone(this.registry), deduplicated: false };
  }

  async addGameFromUrl(
    url: string,
    customName?: string | null,
    category?: string | null,
  ): Promise<AddGameResult> {
    const cand = await this.detectUrl(url, customName);
    const id = `game_url_${this.registry.games.length + 1}`;
    const entry: GameEntry = {
      id,
      name: customName?.trim() || cand.name,
      subtitle: cand.subtitle,
      description: cand.description,
      sourceKind: 'web_url',
      category: category?.trim() || cand.category,
      tags: cand.tags,
      engineTags: cand.engineTags,
      rootPath: url,
      entryFile: url,
      coverPath: null,
      coverDataUrl: null,
      author: cand.author,
      version: cand.version,
      accentColor: cand.accentColor,
      controls: [],
      pinned: false,
      favorite: false,
      addedAt: Math.floor(Date.now() / 1000),
      lastPlayedAt: null,
      playCount: 0,
      totalPlaySeconds: 0,
      bestScore: null,
    };
    this.registry.games.push(entry);
    return { game: entry, registry: structuredClone(this.registry), deduplicated: false };
  }

  async addGamesBatch(paths: string[], category?: string | null): Promise<BatchAddGamesResult> {
    let addedCount = 0;
    for (const p of paths) {
      await this.addGameFromPath(p, null, category);
      addedCount += 1;
    }
    return {
      addedCount,
      skippedCount: 0,
      failed: [],
      registry: structuredClone(this.registry),
    };
  }

  async updateGame(entry: GameEntry): Promise<GameRegistryData> {
    this.registry.games = this.registry.games.map((g) => (g.id === entry.id ? entry : g));
    return structuredClone(this.registry);
  }

  async removeGame(gameId: string): Promise<GameRegistryData> {
    this.registry.games = this.registry.games.filter((g) => g.id !== gameId);
    return structuredClone(this.registry);
  }

  async togglePin(gameId: string): Promise<GameRegistryData> {
    this.registry.games = this.registry.games.map((g) =>
      g.id === gameId ? { ...g, pinned: !g.pinned } : g,
    );
    return structuredClone(this.registry);
  }

  async toggleFavorite(gameId: string): Promise<GameRegistryData> {
    this.registry.games = this.registry.games.map((g) =>
      g.id === gameId ? { ...g, favorite: !g.favorite } : g,
    );
    return structuredClone(this.registry);
  }

  async addCategory(categoryName: string): Promise<GameRegistryData> {
    const trimmed = categoryName.trim();
    if (trimmed && !this.registry.categories.includes(trimmed)) {
      this.registry.categories.push(trimmed);
    }
    return structuredClone(this.registry);
  }

  async upsertCollection(collection: GameCollection): Promise<GameRegistryData> {
    const idx = this.registry.collections.findIndex((c) => c.id === collection.id);
    if (idx >= 0) {
      this.registry.collections[idx] = collection;
    } else {
      this.registry.collections.push({
        ...collection,
        id: collection.id || `col_${Date.now()}`,
      });
    }
    return structuredClone(this.registry);
  }

  async removeCollection(collectionId: string): Promise<GameRegistryData> {
    this.registry.collections = this.registry.collections.filter((c) => c.id !== collectionId);
    return structuredClone(this.registry);
  }

  async getGameReadme(): Promise<GameReadmeDto> {
    return { found: false, content: '', truncated: false, isPlainText: false };
  }

  async readGameReadmeAsset(): Promise<GameReadmeAssetDto> {
    return { found: false, mime: '', dataUrl: '' };
  }

  async getPreferences(): Promise<GamePreferences> {
    return { ...this.prefs };
  }

  async savePreferences(prefs: GamePreferences): Promise<GamePreferences> {
    this.prefs = { ...prefs };
    return { ...this.prefs };
  }

  async getGameSave(gameId: string): Promise<GameSaveEnvelope> {
    return (
      this.saves.get(gameId) ?? {
        gameId,
        updatedAt: 0,
        state: null,
        highScores: [],
      }
    );
  }

  async saveGameState(gameId: string, data: unknown): Promise<GameSaveEnvelope> {
    const prev = await this.getGameSave(gameId);
    const next: GameSaveEnvelope = {
      ...prev,
      updatedAt: Math.floor(Date.now() / 1000),
      state: data,
    };
    this.saves.set(gameId, next);
    return next;
  }

  async clearGameState(gameId: string): Promise<GameSaveEnvelope> {
    return this.saveGameState(gameId, null);
  }

  async submitScore(
    gameId: string,
    score: number,
    label = '',
    meta: unknown = null,
  ): Promise<GameSaveEnvelope> {
    const prev = await this.getGameSave(gameId);
    const now = Math.floor(Date.now() / 1000);
    const highScores = [
      ...prev.highScores,
      { id: `sc_${now}`, score, label, meta, achievedAt: now },
    ]
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);
    const next: GameSaveEnvelope = { ...prev, updatedAt: now, highScores };
    this.saves.set(gameId, next);
    this.registry.games = this.registry.games.map((g) =>
      g.id === gameId ? { ...g, bestScore: highScores[0]?.score ?? null } : g,
    );
    return next;
  }

  async recordPlaySession(
    gameId: string,
    addedSeconds: number,
    incrementCount: boolean,
  ): Promise<GameRegistryData> {
    const now = Math.floor(Date.now() / 1000);
    this.registry.games = this.registry.games.map((g) =>
      g.id === gameId
        ? {
            ...g,
            lastPlayedAt: now,
            playCount: g.playCount + (incrementCount ? 1 : 0),
            totalPlaySeconds: g.totalPlaySeconds + addedSeconds,
          }
        : g,
    );
    return structuredClone(this.registry);
  }

  async openInExplorer(): Promise<void> {
    // 浏览器预览空实现
  }

  async saveScreenshot(gameId: string, dataUrl: string): Promise<ScreenshotEntry> {
    const game = this.registry.games.find((g) => g.id === gameId);
    const id = `shot_${Date.now()}`;
    const fileName = `${id}.png`;
    const entry: ScreenshotEntry = {
      id,
      gameId,
      gameName: game?.name ?? gameId,
      fileName,
      filePath: `%LOCALAPPDATA%\\game-platform\\screenshots\\${fileName}`,
      createdAt: Math.floor(Date.now() / 1000),
      sizeBytes: dataUrl.length,
    };
    this.screenshots.unshift(entry);
    this.screenshotData.set(fileName, dataUrl);
    return entry;
  }

  async listScreenshots(): Promise<ScreenshotEntry[]> {
    return [...this.screenshots];
  }

  async readScreenshotDataUrl(fileName: string): Promise<string> {
    return this.screenshotData.get(fileName) ?? '';
  }

  async deleteScreenshot(screenshotId: string): Promise<ScreenshotEntry[]> {
    this.screenshots = this.screenshots.filter((s) => s.id !== screenshotId);
    return [...this.screenshots];
  }

  async createGameTemplate(
    parentDir: string,
    gameName: string,
    slug?: string | null,
  ): Promise<AddGameResult> {
    const folder = slug?.trim() || 'starter-game';
    return this.addGameFromPath(`${parentDir}\\${folder}`, gameName, '自研本地');
  }

  async getGameDesign(gameId: string): Promise<GameDesignDoc> {
    const existing = this.designs.get(gameId);
    if (existing) return structuredClone(existing);
    return {
      gameId,
      ...EMPTY_DESIGN_PROMPTS,
      updatedAt: 0,
      source: 'empty',
    };
  }

  async saveGameDesign(gameId: string, prompts: GameDesignPrompts): Promise<GameDesignDoc> {
    const doc: GameDesignDoc = {
      gameId,
      ideaBrief: prompts.ideaBrief ?? '',
      promptTechniqueNotes: prompts.promptTechniqueNotes ?? '',
      gameplayPrompt: prompts.gameplayPrompt,
      artAssetPrompt: prompts.artAssetPrompt,
      uiHudPrompt: prompts.uiHudPrompt,
      audioSoundscapePrompt: prompts.audioSoundscapePrompt,
      techPlatformPrompt: prompts.techPlatformPrompt,
      updatedAt: Math.floor(Date.now() / 1000),
      source: 'saved',
    };
    this.designs.set(gameId, doc);
    return structuredClone(doc);
  }

  async createDesignIdea(
    name: string,
    subtitle?: string | null,
    category?: string | null,
    prompts?: Partial<GameDesignPrompts> | null,
  ): Promise<AddGameResult> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('游戏设计名称不能为空');
    const id = `design_${this.registry.games.length + 1}_${Date.now()}`;
    const finalCat = category?.trim() || '3D 创意';
    if (!this.registry.categories.includes(finalCat)) {
      this.registry.categories.push(finalCat);
    }
    const entry: GameEntry = {
      id,
      name: trimmed,
      subtitle: subtitle?.trim() || '',
      description: '纯提示词灵感构想，后续制作完成后可直接原位关联游戏本体。',
      sourceKind: 'design_only',
      category: finalCat,
      tags: ['灵感构想'],
      engineTags: ['纯提示词'],
      rootPath: '',
      entryFile: '',
      coverPath: null,
      coverDataUrl: null,
      author: '游戏创意中心',
      version: 'draft',
      accentColor: '#9a6700',
      controls: [],
      pinned: false,
      favorite: false,
      addedAt: Math.floor(Date.now() / 1000),
      lastPlayedAt: null,
      playCount: 0,
      totalPlaySeconds: 0,
      bestScore: null,
    };
    this.registry.games.push(entry);
    const normalized: GameDesignPrompts = {
      ideaBrief: prompts?.ideaBrief ?? '',
      promptTechniqueNotes: prompts?.promptTechniqueNotes ?? '',
      gameplayPrompt: prompts?.gameplayPrompt ?? '',
      artAssetPrompt: prompts?.artAssetPrompt ?? '',
      uiHudPrompt: prompts?.uiHudPrompt ?? '',
      audioSoundscapePrompt: prompts?.audioSoundscapePrompt ?? '',
      techPlatformPrompt: prompts?.techPlatformPrompt ?? '',
    };
    if (Object.values(normalized).some((v) => v.trim().length > 0)) {
      await this.saveGameDesign(id, normalized);
    }
    return { game: structuredClone(entry), registry: structuredClone(this.registry), deduplicated: false };
  }

  async linkDesignSource(gameId: string, target: string): Promise<AddGameResult> {
    const trimmed = target.trim();
    if (!trimmed) throw new Error('请填写游戏本地目录、单文件 HTML 路径或开发服 URL');
    const idx = this.registry.games.findIndex((g) => g.id === gameId);
    if (idx < 0) throw new Error(`未找到游戏：${gameId}`);
    const current = this.registry.games[idx];
    if (current.sourceKind !== 'design_only') {
      throw new Error(`「${current.name}」已关联可运行入口，无需重复关联`);
    }
    const builtinMatch = trimmed.match(/^builtin:(.+)$/i);
    if (builtinMatch) {
      const slug = builtinMatch[1].trim().toLowerCase();
      const targetGame = this.registry.games.find(
        (g) =>
          g.sourceKind === 'builtin' &&
          (g.id.toLowerCase() === slug || g.rootPath.toLowerCase() === slug),
      );
      if (!targetGame) throw new Error(`未找到内置游戏：${slug}`);
      return this.mergeDesignIdea(gameId, targetGame.id);
    }
    const isUrl = /^https?:\/\//i.test(trimmed);
    const cand = isUrl ? await this.detectUrl(trimmed, current.name) : await this.detectPath(trimmed);
    const updated: GameEntry = {
      ...current,
      sourceKind: cand.sourceKind,
      rootPath: cand.rootPath,
      entryFile: cand.entryFile,
      engineTags: cand.engineTags,
      controls: cand.controls,
      subtitle: current.subtitle || cand.subtitle,
      description:
        !current.description.trim() || current.description.includes('纯提示词灵感构想')
          ? cand.description
          : current.description,
      version: current.version === 'draft' ? cand.version : current.version,
    };
    this.registry.games[idx] = updated;
    return { game: structuredClone(updated), registry: structuredClone(this.registry), deduplicated: false };
  }

  async listGameFiles(gameId: string): Promise<GameFilesListing> {
    const game = this.registry.games.find((g) => g.id === gameId);
    if (!game) throw new Error(`未找到游戏：${gameId}`);
    if (game.sourceKind === 'design_only' || game.sourceKind === 'web_url') {
      return {
        gameId: game.id,
        sourceKind: game.sourceKind,
        rootPath: game.rootPath,
        entryFile: game.entryFile,
        readable: false,
        totalFiles: 0,
        totalBytes: 0,
        truncated: false,
        files: [],
      };
    }
    const files = [
      {
        relPath: game.entryFile || 'index.html',
        name: game.entryFile || 'index.html',
        category: 'code' as const,
        sizeBytes: 2048,
        isEntry: true,
        isImage: false,
      },
      {
        relPath: 'game.js',
        name: 'game.js',
        category: 'code' as const,
        sizeBytes: 8192,
        isEntry: false,
        isImage: false,
      },
      {
        relPath: 'cover.svg',
        name: 'cover.svg',
        category: 'art' as const,
        sizeBytes: 3420,
        isEntry: false,
        isImage: true,
      },
      {
        relPath: 'README.md',
        name: 'README.md',
        category: 'doc' as const,
        sizeBytes: 1280,
        isEntry: false,
        isImage: false,
      },
    ];
    return {
      gameId: game.id,
      sourceKind: game.sourceKind,
      rootPath: game.rootPath,
      entryFile: game.entryFile,
      readable: true,
      totalFiles: files.length,
      totalBytes: files.reduce((s, f) => s + f.sizeBytes, 0),
      truncated: false,
      files,
    };
  }

  async mergeDesignIdea(ideaGameId: string, targetGameId: string): Promise<AddGameResult> {
    const idea = this.registry.games.find((g) => g.id === ideaGameId);
    const target = this.registry.games.find((g) => g.id === targetGameId);
    if (!idea || !target) throw new Error('未找到构想或目标游戏');
    if (idea.sourceKind !== 'design_only') throw new Error('源条目不是纯构想');
    if (target.sourceKind === 'design_only') throw new Error('目标条目尚未关联可运行本体');

    const ideaDesign = this.designs.get(ideaGameId);
    const targetDesign = this.designs.get(targetGameId);
    if (ideaDesign) {
      const mergedDoc: GameDesignDoc = {
        gameId: targetGameId,
        ideaBrief: targetDesign?.ideaBrief || ideaDesign.ideaBrief,
        promptTechniqueNotes: targetDesign?.promptTechniqueNotes || ideaDesign.promptTechniqueNotes,
        gameplayPrompt: targetDesign?.gameplayPrompt || ideaDesign.gameplayPrompt,
        artAssetPrompt: targetDesign?.artAssetPrompt || ideaDesign.artAssetPrompt,
        uiHudPrompt: targetDesign?.uiHudPrompt || ideaDesign.uiHudPrompt,
        audioSoundscapePrompt:
          targetDesign?.audioSoundscapePrompt || ideaDesign.audioSoundscapePrompt,
        techPlatformPrompt: targetDesign?.techPlatformPrompt || ideaDesign.techPlatformPrompt,
        updatedAt: Math.floor(Date.now() / 1000),
        source: 'saved',
      };
      this.designs.set(targetGameId, mergedDoc);
    }

    const mergedEntry: GameEntry = {
      ...target,
      pinned: target.pinned || idea.pinned,
      favorite: target.favorite || idea.favorite,
      designOriginId: target.designOriginId ?? idea.id,
    };
    this.registry.games = this.registry.games
      .filter((g) => g.id !== ideaGameId)
      .map((g) => (g.id === targetGameId ? mergedEntry : g));
    this.registry.collections = this.registry.collections.map((c) => ({
      ...c,
      gameIds: Array.from(new Set(c.gameIds.map((id) => (id === ideaGameId ? targetGameId : id)))),
    }));
    return {
      game: structuredClone(mergedEntry),
      registry: structuredClone(this.registry),
      deduplicated: true,
    };
  }

  async getPromptGuide(): Promise<PromptGuideDoc> {
    return {
      ...createMockPromptGuideBase(),
      customRules: structuredClone(this.customPromptRules),
    };
  }

  async upsertCustomPromptRule(rule: CustomPromptRuleInput): Promise<PromptGuideDoc> {
    const title = rule.title.trim();
    const summary = rule.summary.trim();
    if (!title) throw new Error('规则标题不能为空');
    if (!summary) throw new Error('规律要点不能为空');
    if (rule.id && /^r\d+-\d+$/.test(rule.id.trim())) {
      throw new Error(`内置规范规则（${rule.id.trim()}）为只读正本`);
    }
    const chapterId = MOCK_PROMPT_CHAPTER_IDS.has(rule.chapterId)
      ? rule.chapterId
      : 'ch8-verification';
    const dedupTags: string[] = [];
    const seenTags = new Set<string>();
    for (const raw of rule.tags) {
      const cleaned = raw.trim().slice(0, 32);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seenTags.has(key)) continue;
      seenTags.add(key);
      dedupTags.push(cleaned);
      if (dedupTags.length >= 8) break;
    }
    const now = Math.floor(Date.now() / 1000);
    const copySnippet =
      rule.copySnippet.trim() ||
      (rule.goodPrompt.trim() ? `- **${title}**：${rule.goodPrompt.trim()}` : `- **${title}**：${summary}`);
    const existingIdx = rule.id
      ? this.customPromptRules.findIndex((item) => item.id === rule.id)
      : -1;
    if (existingIdx >= 0) {
      this.customPromptRules[existingIdx] = {
        ...this.customPromptRules[existingIdx],
        chapterId,
        title,
        priority: rule.priority,
        targetSection: rule.targetSection,
        summary,
        badPrompt: rule.badPrompt.trim(),
        goodPrompt: rule.goodPrompt.trim(),
        whyItWorks: rule.whyItWorks.trim(),
        caseEvidence: rule.caseEvidence.trim(),
        copySnippet,
        tags: dedupTags,
        builtin: false,
        updatedAt: now,
      };
    } else {
      this.customPromptRules.push({
        id: `prule_${this.customPromptRules.length + 1}_${Date.now()}`,
        chapterId,
        code: `C${String(this.customPromptRules.length + 1).padStart(2, '0')}`,
        title,
        priority: rule.priority,
        targetSection: rule.targetSection,
        summary,
        badPrompt: rule.badPrompt.trim(),
        goodPrompt: rule.goodPrompt.trim(),
        whyItWorks: rule.whyItWorks.trim(),
        caseEvidence: rule.caseEvidence.trim(),
        copySnippet,
        tags: dedupTags,
        builtin: false,
        updatedAt: now,
      });
    }
    this.customPromptRules = this.customPromptRules.map((item, idx) => ({
      ...item,
      code: `C${String(idx + 1).padStart(2, '0')}`,
    }));
    return this.getPromptGuide();
  }

  async deleteCustomPromptRule(ruleId: string): Promise<PromptGuideDoc> {
    const prev = this.customPromptRules.length;
    this.customPromptRules = this.customPromptRules
      .filter((item) => item.id !== ruleId)
      .map((item, idx) => ({ ...item, code: `C${String(idx + 1).padStart(2, '0')}` }));
    if (this.customPromptRules.length === prev) {
      throw new Error(`未找到可删除的自定义规则：${ruleId}`);
    }
    return this.getPromptGuide();
  }

  async exportPromptGuideMarkdown(): Promise<string> {
    const doc = await this.getPromptGuide();
    return renderMockPromptGuideMarkdown(doc);
  }

  getGameStageUrl(game: GameEntry, nonce: number): string {
    if (game.sourceKind === 'design_only') return 'about:blank';
    if (game.sourceKind === 'web_url') return game.entryFile;
    return `about:blank#${encodeURIComponent(game.id)}-${nonce}`;
  }
}

export const defaultTransport: GamePlatformTransport = isTauriRuntime()
  ? new TauriGameTransport()
  : new MockGameTransport();
