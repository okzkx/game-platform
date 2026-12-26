import type { GamePlatformTransport } from '../transport';
import type {
  AddGameResult,
  BatchAddGamesResult,
  BootstrapPayload,
  CustomPromptRuleInput,
  DetectedGameCandidate,
  GameCollection,
  GameDesignDoc,
  GameDesignPrompts,
  GameEntry,
  GameFilesListing,
  GamePreferences,
  GameReadmeAssetDto,
  GameReadmeDto,
  GameRegistryData,
  GameSaveEnvelope,
  PromptGuideDoc,
  ScreenshotEntry,
} from '../types';
import type { Sep1865Client } from './sep1865Client';

/**
 * SEP-1865 MCP App 业务传输实现（零 `@tauri-apps/*` 依赖）：
 * - 全部 32 项业务调用经 `Sep1865Client.callTool` 转发至纯 Rust `game-platform-mcp.exe`；
 * - 从 `game_bootstrap` 获取伴生的本机回环资源服地址 `assetBaseUrl`，让内置与本地 Three.js 3D 小游戏无缝跑在子 iframe 中。
 */
export class McpGameTransport implements GamePlatformTransport {
  private readonly client: Sep1865Client;
  private assetBaseUrl: string | null = null;

  constructor(client: Sep1865Client) {
    this.client = client;
  }

  getAssetBaseUrl(): string | null {
    return this.assetBaseUrl;
  }

  async bootstrap(): Promise<BootstrapPayload> {
    const payload = await this.client.callTool<BootstrapPayload>('game_bootstrap');
    if (typeof payload?.assetBaseUrl === 'string' && payload.assetBaseUrl.trim().length > 0) {
      this.assetBaseUrl = payload.assetBaseUrl.trim().replace(/\/+$/, '');
    }
    return payload;
  }

  listRegistry(): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('game_list_registry');
  }

  detectPath(path: string): Promise<DetectedGameCandidate> {
    return this.client.callTool<DetectedGameCandidate>('game_detect_path', { path });
  }

  detectUrl(url: string, customName?: string | null): Promise<DetectedGameCandidate> {
    return this.client.callTool<DetectedGameCandidate>('game_detect_url', {
      url,
      customName: customName ?? null,
    });
  }

  scanParentDir(parentDir: string): Promise<DetectedGameCandidate[]> {
    return this.client.callTool<DetectedGameCandidate[]>('game_scan_parent_dir', { parentDir });
  }

  addGameFromPath(
    path: string,
    customName?: string | null,
    category?: string | null,
  ): Promise<AddGameResult> {
    return this.client.callTool<AddGameResult>('game_add_from_path', {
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
    return this.client.callTool<AddGameResult>('game_add_from_url', {
      url,
      customName: customName ?? null,
      category: category ?? null,
    });
  }

  addGamesBatch(paths: string[], category?: string | null): Promise<BatchAddGamesResult> {
    return this.client.callTool<BatchAddGamesResult>('game_add_batch', {
      paths,
      category: category ?? null,
    });
  }

  updateGame(entry: GameEntry): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('game_update', { entry });
  }

  removeGame(gameId: string): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('game_remove', { gameId });
  }

  togglePin(gameId: string): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('game_toggle_pin', { gameId });
  }

  toggleFavorite(gameId: string): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('game_toggle_favorite', { gameId });
  }

  addCategory(categoryName: string): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('game_add_category', { categoryName });
  }

  upsertCollection(collection: GameCollection): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('collection_upsert', { collection });
  }

  removeCollection(collectionId: string): Promise<GameRegistryData> {
    return this.client.callTool<GameRegistryData>('collection_remove', { collectionId });
  }

  getGameReadme(gameId: string): Promise<GameReadmeDto> {
    return this.client.callTool<GameReadmeDto>('game_get_readme', { gameId });
  }

  readGameReadmeAsset(gameId: string, relativeSrc: string): Promise<GameReadmeAssetDto> {
    return this.client.callTool<GameReadmeAssetDto>('game_read_readme_asset', {
      gameId,
      relativeSrc,
    });
  }

  getPreferences(): Promise<GamePreferences> {
    return this.client.callTool<GamePreferences>('game_get_preferences');
  }

  savePreferences(prefs: GamePreferences): Promise<GamePreferences> {
    return this.client.callTool<GamePreferences>('game_save_preferences', { prefs });
  }

  getGameSave(gameId: string): Promise<GameSaveEnvelope> {
    return this.client.callTool<GameSaveEnvelope>('game_get_save', { gameId });
  }

  saveGameState(gameId: string, data: unknown): Promise<GameSaveEnvelope> {
    return this.client.callTool<GameSaveEnvelope>('game_save_state', { gameId, data });
  }

  clearGameState(gameId: string): Promise<GameSaveEnvelope> {
    return this.client.callTool<GameSaveEnvelope>('game_clear_state', { gameId });
  }

  submitScore(
    gameId: string,
    score: number,
    label?: string,
    meta?: unknown,
  ): Promise<GameSaveEnvelope> {
    return this.client.callTool<GameSaveEnvelope>('game_submit_score', {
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
    return this.client.callTool<GameRegistryData>('game_record_play_session', {
      gameId,
      addedSeconds,
      incrementCount,
    });
  }

  openInExplorer(path: string): Promise<void> {
    return this.client.callTool<void>('game_open_in_explorer', { path });
  }

  saveScreenshot(gameId: string, dataUrl: string): Promise<ScreenshotEntry> {
    return this.client.callTool<ScreenshotEntry>('game_save_screenshot', { gameId, dataUrl });
  }

  listScreenshots(): Promise<ScreenshotEntry[]> {
    return this.client.callTool<ScreenshotEntry[]>('game_list_screenshots');
  }

  readScreenshotDataUrl(fileName: string): Promise<string> {
    return this.client.callTool<string>('game_read_screenshot', { fileName });
  }

  deleteScreenshot(screenshotId: string): Promise<ScreenshotEntry[]> {
    return this.client.callTool<ScreenshotEntry[]>('game_delete_screenshot', { screenshotId });
  }

  createGameTemplate(
    parentDir: string,
    gameName: string,
    slug?: string | null,
  ): Promise<AddGameResult> {
    return this.client.callTool<AddGameResult>('game_create_template', {
      parentDir,
      gameName,
      slug: slug ?? null,
    });
  }

  getGameDesign(gameId: string): Promise<GameDesignDoc> {
    return this.client.callTool<GameDesignDoc>('game_get_design', { gameId });
  }

  saveGameDesign(gameId: string, prompts: GameDesignPrompts): Promise<GameDesignDoc> {
    return this.client.callTool<GameDesignDoc>('game_save_design', {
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
    return this.client.callTool<AddGameResult>('game_create_design_idea', {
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
    return this.client.callTool<AddGameResult>('game_link_design_source', { gameId, target });
  }

  listGameFiles(gameId: string): Promise<GameFilesListing> {
    return this.client.callTool<GameFilesListing>('game_list_files', { gameId });
  }

  mergeDesignIdea(ideaGameId: string, targetGameId: string): Promise<AddGameResult> {
    return this.client.callTool<AddGameResult>('game_merge_design_idea', {
      ideaGameId,
      targetGameId,
    });
  }

  getPromptGuide(): Promise<PromptGuideDoc> {
    return this.client.callTool<PromptGuideDoc>('game_get_prompt_guide');
  }

  upsertCustomPromptRule(rule: CustomPromptRuleInput): Promise<PromptGuideDoc> {
    return this.client.callTool<PromptGuideDoc>('game_upsert_prompt_rule', { rule });
  }

  deleteCustomPromptRule(ruleId: string): Promise<PromptGuideDoc> {
    return this.client.callTool<PromptGuideDoc>('game_delete_prompt_rule', { ruleId });
  }

  exportPromptGuideMarkdown(): Promise<string> {
    return this.client.callTool<string>('game_export_prompt_guide_markdown');
  }

  getGameStageUrl(game: GameEntry, nonce: number): string {
    if (game.sourceKind === 'design_only') {
      return 'about:blank';
    }
    if (game.sourceKind === 'web_url') {
      return game.entryFile;
    }
    const entry = (game.entryFile || 'index.html').replace(/^\/+/, '');
    if (this.assetBaseUrl) {
      return `${this.assetBaseUrl}/game/${encodeURIComponent(game.id)}/${entry}?v=${nonce}`;
    }
    return `about:blank#${encodeURIComponent(game.id)}-${nonce}`;
  }
}
