# 泡泡玩 BUBBLE PLAY

Your Photos. Your Little Games.

泡泡玩是一款把自己的照片变成统一风格收藏卡片，并用这些卡片玩连连看和消消乐的轻量小游戏。

## 已完成

- 响应式大厅、创建页、卡片工坊、卡组详情和游戏流程
- 支持拖拽、相册、拍照和电脑文件导入
- 每组支持 6–12 张照片
- 导入图片后自动生成统一的「泡泡手绘」卡片，不需要选择画风
- 在浏览器内自动去背景、柔化细节、调整色阶并添加贴纸描边和投影，支持单张失败重试
- 用 IndexedDB 分别保存原图和贴纸，以及卡组、游戏进度和最佳成绩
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
- `src/pages/CreateDeckPage.tsx`：照片导入和卡组创建
- `src/pages/DeckPages.tsx`：卡组库、工坊和卡组详情
- `src/pages/LinkGamePages.tsx`：连连看关卡地图、游戏和结算
- `src/pages/Match3GamePage.tsx`：消消乐关卡地图、游戏和结算
- `src/data/sticker.ts`：本地背景分离、保边平滑、颜色优化和轮廓增强
- `src/data/stylize.ts`：浏览器图片解码、贴纸合成及导出
- `src/data/database.ts`：IndexedDB 本地数据存储
- `src/games/`：连连看、消消乐和关卡逻辑
- `src/styles.css`：主题样式和手机、平板、电脑端响应式布局
- `tests/`：单元测试和 Playwright 三端测试

数据保存在当前浏览器的当前来源下，不会自动跨设备同步。为了兼容之前的本地版本，IndexedDB 数据库仍使用 `momo-play` 名称。

## 本地贴纸处理

照片不会上传。页面加载后，导入、处理、保存和使用卡组均在浏览器内完成，不需要联网调用生成服务、配置密钥或下载模型。第一次打开网站及重新加载网页仍需要访问静态站点。

浏览器逐张解码照片，保留长宽比，用最长边 448 像素的工作图进行处理。已有透明背景的图片沿用原有轮廓；其他照片从边缘取色，只移除与边缘连通的相近背景。以纯色、与主体对比明显的背景效果最好。复杂背景或低对比度可能分离不准，无法可靠分离时会保留圆角完整画面。这是像素滤镜，不会重新绘制人物或虚构细节。

保存卡组时，原图与 512 × 512 透明贴纸一起写入当前浏览器。卡框和底色由已有卡片组件与游戏棋盘渲染。旧卡组不会被重新处理或覆盖。清除网站数据会同时删除本机保存的照片、卡组和进度。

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

Playwright 测试覆盖手机、平板和桌面尺寸，以及断网导入、生成卡片、保存卡组、进入游戏和真实操作流程。
