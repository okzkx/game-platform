import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';

/**
 * SEP-1865 单文件 MCP App 前端构建配置：
 * - 仅打包无 `@tauri-apps/*` 依赖的 `mcp-main.tsx`，通过 `vite-plugin-singlefile` 内联全部 JS/CSS/离线拉丁字体；
 * - 产物输出到 `dist-mcp/index.html`（体积远小于 10 MiB 上限），供 `game-platform-mcp.exe` 交付给 `app-platform` 或 Antigravity。
 */
export default defineConfig({
  root: path.resolve(import.meta.dirname, 'ui'),
  plugins: [
    react(),
    viteSingleFile(),
    {
      name: 'rename-mcp-html-to-index',
      enforce: 'post',
      generateBundle(_, bundle) {
        const asset = bundle['mcp-app.html'];
        if (asset) {
          asset.fileName = 'index.html';
          bundle['index.html'] = asset;
          delete bundle['mcp-app.html'];
        }
      },
    },
  ],
  clearScreen: false,
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist-mcp'),
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      input: path.resolve(import.meta.dirname, 'ui/mcp-app.html'),
      output: {
        // 保持入口 HTML 文件名为 index.html，与 MCP 服务端路径约定完全一致
        entryFileNames: 'assets/[name].js',
      },
    },
  },
});
