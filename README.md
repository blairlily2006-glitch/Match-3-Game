# 泡泡玩 BUBBLE PLAY

Your Photos. Your Little Games.

泡泡玩是一款把自己的照片变成统一风格收藏卡片，并用这些卡片玩连连看和消消乐的轻量小游戏。

## 已完成

- 响应式大厅、创建页、卡片工坊、卡组详情和游戏流程
- 支持拖拽、相册和电脑本地上传照片
- 每组支持 6–12 张照片
- 导入图片后自动生成统一的「泡泡手绘」卡片，不需要选择画风
- 保留原图主色并加入手绘线条、轻微像素笔触；人物照片会请求转换为可爱的手绘小人物，并支持单张失败重试
- 本地保存卡组、卡片图片、游戏进度和最佳成绩
- 连连看：相同卡片连接路径最多两个转弯，支持提示、洗牌和倒计时
- 消消乐：滑动交换相邻卡片，三个及以上相同卡片消除，支持下落、连锁和特殊卡片
- 两种游戏各有 10 个关卡，首关解锁，通关后解锁下一关
- GitHub Pages 自动构建和发布

## 本地运行

建议使用 Node.js 22 或更高版本。在仓库根目录运行：

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

打开终端打印的地址，默认是 `http://127.0.0.1:5173/`。

当前 Windows 工作区无全局 npm 时，也可以使用项目内命令：

```powershell
node .tools/npm/bin/npm-cli.js run dev -- --host 127.0.0.1
```

## 项目结构

- `src/main.tsx`：React 入口和路由模式
- `src/app/AppShell.tsx`：共享导航、音效和应用壳
- `src/app/routes.tsx`：页面路由
- `src/pages/CreateDeckPage.tsx`：照片上传和卡组创建
- `src/pages/DeckPages.tsx`：卡组库、工坊和卡组详情
- `src/pages/LinkGamePages.tsx`：连连看关卡地图、游戏和结算
- `src/pages/Match3GamePage.tsx`：消消乐关卡地图、游戏和结算
- `src/data/stylize.ts`：本地 Demo 卡片风格化和后端 AI 接口适配
- `src/data/database.ts`：IndexedDB 本地数据存储
- `src/games/`：连连看、消消乐和关卡逻辑
- `src/styles.css`：主题样式和手机、平板、电脑端响应式布局
- `tests/`：单元测试和 Playwright 三端测试

数据保存在当前浏览器的当前来源下，不会自动跨设备同步。为了兼容之前的本地版本，IndexedDB 数据库仍使用 `momo-play` 名称。

## AI 图片生成

当前默认使用明确标记的本地 Demo 模式：它会把用户图片处理成保留原色的统一手绘卡片，不需要 API Key。

如需让人物照片真正生成动画小人物，请部署 `functions/api/stylize.ts` 对应的后端服务，并在前端配置：

```text
VITE_CARD_STYLIZE_ENDPOINT=/api/stylize
```

后端使用 `OPENAI_API_KEY`，可通过 `OPENAI_IMAGE_MODEL` 覆盖默认图片模型。AI 密钥必须保存在后端环境变量中，不能放在前端或使用 `VITE_` 前缀暴露。GitHub Pages 版本默认保持本地 Demo 模式，因为 GitHub Pages 只托管静态文件。

## GitHub Pages

推送到 `main` 后，GitHub Actions 会自动检查、构建并发布到：

`https://blairlily2006-glitch.github.io/Match-3-Game/`

子目录部署使用 HashRouter，例如：

```text
https://blairlily2006-glitch.github.io/Match-3-Game/#/create
```

## 验证

```sh
npm run check
npm test
npm run build
npm run test:ui
```

Playwright 测试覆盖手机、平板和桌面尺寸，以及上传、生成卡片、保存卡组、进入游戏和真实操作流程。
