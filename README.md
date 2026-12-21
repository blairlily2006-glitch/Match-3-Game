# MOMO PLAY

Your Photos. Your Little Games.

第一阶段只交付应用外壳、导航、响应式布局、偏好设置、路由和本地存储基础。
首页插图为本地静态品牌素材，不是用户卡组。未接入上传、AI、卡组编辑、游戏或计分逻辑。

## 本地运行

建议使用 Node.js 24 和 npm。在仓库根目录运行：

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

打开终端打印的地址，默认是 http://127.0.0.1:5173/ 。按 Ctrl+C 停止前台服务。

当前 Windows 工作区已装好依赖，无全局 npm 时可直接启动：

```powershell
node node_modules/vite/bin/vite.js --host 127.0.0.1
```

本机另有未入库的 npm 副本，可以用 `node .tools/npm/bin/npm-cli.js` 代替 `npm`。
新克隆的仓库请使用常规 Node.js 和 npm 环境。

## 文件和数据

- `src/main.tsx`：React 与 BrowserRouter 入口。
- `src/app/AppShell.tsx`：共享导航、偏好弹窗、音效与减少动态效果。
- `src/app/routes.tsx`、`src/pages/ShellPages.tsx`：路由、首页、空状态与未开放提示。
- `src/styles.css`：Tailwind CSS、主题和响应式布局。默认手机底部导航，从 720px 起为平板顶部导航，从 1024px 起为宽屏布局；矮横屏另有规则。
- `src/domain/models.ts`：卡片、卡组、风格、游戏、关卡和记录类型。照片数量限制仅定义常量，后续上传阶段加入运行时校验。
- `src/data/database.ts`：IndexedDB `momo-play` v1。`decks` 保存卡组与卡片元信息，`images` 按 ID 保存 Blob，`progress` 按 `[game, level]` 保存独立纪录，`settings` 保存偏好。
- `src/state/preferences.ts`：Zustand 偏好状态与 IndexedDB 读写。存储被禁用时仅在内存中生效。
- `public/`：本地 WebP 插图和图标，无外部图片请求。

三端共用前端代码和数据模型。数据仅保存在当前浏览器的当前来源下，不会自动跨设备或跨域名同步。清除网站数据会一并清除本地记录。
本阶段无需任何 API Key。未来 AI 密钥只允许配置在后端，不得使用 `VITE_` 前缀暴露给客户端。

## 路由

| 路径 | 当前状态 |
| --- | --- |
| `/` | 大厅外壳 |
| `/decks` | 我的卡组空状态 |
| `/create`、`/studio`、`/decks/:deckId` | 创建、工坊、详情占位 |
| `/games` | 游戏选择占位 |
| `/games/:game/levels` | 关卡地图占位 |
| `/games/:game/play/:level`、`/games/:game/result/:level` | 游戏、结算占位 |

`:game` 仅接受 `link` 和 `match3`，`:level` 仅接受 `1` 到 `10`。无效地址显示返回大厅入口。
根路径部署使用 BrowserRouter，需配置 SPA 回退到 `index.html`。

## GitHub Pages

推送到 `main` 后，GitHub Actions 自动测试、构建并发布到
https://blairlily2006-glitch.github.io/Match-3-Game/ 。
子目录部署使用 HashRouter（例如 `#/decks`），支持直接刷新。
本地可用 `npm run build -- --base=/Match-3-Game/` 构建，再用
`npm run preview -- --base=/Match-3-Game/` 预览。

## 验证

```sh
npm run build
npm test
npx playwright install chromium
npm run test:ui
```

若已安装 Chrome，可以跳过下载 Chromium，在 PowerShell 执行 `$env:PLAYWRIGHT_CHANNEL='chrome'` 后运行浏览器测试。
Playwright 使用 `127.0.0.1:5173`，本地若已有该项目的开发服务会直接复用。
`tests/storage.test.ts` 验证数据库，`tests/shell.spec.ts` 检查导航、设置、异常存储、路由和三端布局。
浏览器测试截图在 `test-results/`，不入库。
