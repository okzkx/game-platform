#!/usr/bin/env node
/**
 * 架构边界自动化守护脚本：
 * 1. 纯 Rust 核心库（根 Cargo.toml 与 src/**）严禁引入任何 `tauri` 依赖或 `tauri::` 引用；
 * 2. 前端 `ui/src/**` 仅允许 `transport.ts` 与 `host/tauriHostBridge.ts` 导入 `@tauri-apps/*`；
 * 3. `games/**` 必须保持 100% 纯 Web，严禁直接引用 `@tauri-apps/*` 或 `__TAURI_INTERNALS__`；
 * 4. `tauri.conf.json` 必须配置 `decorations: false`、`shadow: true` 与 `font-src 'self' data:`；
 * 5. `capabilities/default.json` 必须显式包含窗口控制与缩放必配权限。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const errors = [];

function walk(dir, extFilter) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full, extFilter));
    } else if (!extFilter || extFilter.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

// 1. 根 Cargo.toml 严禁声明 tauri 依赖
const rootCargo = fs.readFileSync(path.join(root, 'Cargo.toml'), 'utf8');
if (/^\s*tauri[\w-]*\s*=/m.test(rootCargo)) {
  errors.push('根 Cargo.toml 不得直接依赖任何 tauri crate（须保持纯 Rust 核心零耦合）');
}

// 2. 纯 Rust src/ 严禁引用 tauri:: 或 use tauri（排除纯注释行）
for (const rsFile of walk(path.join(root, 'src'), ['.rs'])) {
  const codeOnly = fs
    .readFileSync(rsFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
  if (/\btauri::|\buse\s+tauri\b|extern\s+crate\s+tauri\b/.test(codeOnly)) {
    errors.push(`纯 Rust 核心文件存在 tauri 引用：${path.relative(root, rsFile)}`);
  }
}

// 3. 前端仅允许 transport.ts 与 host/tauriHostBridge.ts 导入 @tauri-apps/
const allowedTauriUi = new Set([
  path.normalize('ui/src/transport.ts'),
  path.normalize('ui/src/host/tauriHostBridge.ts'),
]);
for (const uiFile of walk(path.join(root, 'ui/src'), ['.ts', '.tsx'])) {
  const rel = path.normalize(path.relative(root, uiFile));
  if (allowedTauriUi.has(rel) || rel.endsWith('.test.ts') || rel.endsWith('.test.tsx')) {
    continue;
  }
  const content = fs.readFileSync(uiFile, 'utf8');
  if (/from\s+['"]@tauri-apps\//.test(content) || /import\s*\(\s*['"]@tauri-apps\//.test(content)) {
    errors.push(`禁止在桥接层外直接导入 @tauri-apps/*：${rel}`);
  }
}

// 4. games/** 保持 100% 纯 Web，严禁耦合 Tauri
for (const gFile of walk(path.join(root, 'games'), ['.js', '.mjs', '.html', '.ts'])) {
  const content = fs.readFileSync(gFile, 'utf8');
  if (/@tauri-apps\/|__TAURI_INTERNALS__/.test(content)) {
    errors.push(`纯 Web 小游戏文件禁止耦合 Tauri API：${path.relative(root, gFile)}`);
  }
}

// 5. tauri.conf.json 与 capabilities 必备项校验
const tauriConf = JSON.parse(
  fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'),
);
const mainWin = tauriConf?.app?.windows?.[0];
if (!mainWin || mainWin.decorations !== false || mainWin.shadow !== true) {
  errors.push('src-tauri/tauri.conf.json 主窗口必须配置 decorations: false 且 shadow: true');
}
const csp = String(tauriConf?.app?.security?.csp ?? '');
if (!csp.includes("font-src 'self' data:")) {
  errors.push("src-tauri/tauri.conf.json CSP 必须显式放行 font-src 'self' data:");
}

const caps = JSON.parse(
  fs.readFileSync(path.join(root, 'src-tauri/capabilities/default.json'), 'utf8'),
);
const permNames = new Set(
  (caps.permissions ?? []).map((p) => (typeof p === 'string' ? p : p?.identifier)),
);
for (const req of [
  'core:window:allow-start-dragging',
  'core:window:allow-minimize',
  'core:window:allow-toggle-maximize',
  'core:window:allow-close',
  'core:window:allow-destroy',
  'core:webview:allow-set-webview-zoom',
]) {
  if (!permNames.has(req)) {
    errors.push(`src-tauri/capabilities/default.json 缺少必配权限：${req}`);
  }
}

// 6. SEP-1865 MCP 双宿配置与单文件零 Tauri 残留检查
const mcpConfigPath = path.join(root, 'mcp_config.json');
if (!fs.existsSync(mcpConfigPath)) {
  errors.push('根目录缺少 SEP-1865 配置文件 mcp_config.json');
} else {
  try {
    const mcpJson = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
    const servers = mcpJson?.mcpServers ?? {};
    const first = Object.values(servers)[0];
    if (!first || typeof first.command !== 'string' || !first.command.includes('game-platform-mcp')) {
      errors.push('mcp_config.json 的 mcpServers 入口必须指向 game-platform-mcp 二进制');
    }
  } catch (e) {
    errors.push(`mcp_config.json 解析失败：${e.message}`);
  }
}

const distMcpHtml = path.join(root, 'dist-mcp/index.html');
if (fs.existsSync(distMcpHtml)) {
  const html = fs.readFileSync(distMcpHtml, 'utf8');
  if (html.includes('__TAURI_INTERNALS__') || html.includes('@tauri-apps/')) {
    errors.push('dist-mcp/index.html 不得包含 @tauri-apps/* 或 __TAURI_INTERNALS__ 残留');
  }
}

if (errors.length > 0) {
  console.error('[check:arch] 架构红线检查失败：');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('[check:arch] 架构零耦合、纯 Web 游戏隔离与 Tauri 窗口权限校验通过');
