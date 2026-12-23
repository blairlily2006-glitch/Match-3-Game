# 泡泡玩 BUBBLE PLAY

Your Photos. Your Little Games.

泡泡玩是一款把自己的照片变成统一风格收藏卡片，并用这些卡片玩连连看和消消乐的轻量小游戏。

## 已完成

- 响应式大厅、创建页、卡片工坊、卡组详情和游戏流程
- 支持拖拽、相册、拍照和电脑文件导入
- 每组支持 6–12 张照片
- 「治愈系动画」在线浏览器 AI 和 Windows 本机 AI 抠图重绘：蜡笔绘本、复古平涂，两种笔触均导出透明 PNG
- 支持原图对比、单张重画、下载 PNG 和收藏到个人素材库
- 用 IndexedDB 保存原图、卡片图、个人素材、卡组、游戏进度和最佳成绩
- 连连看：相同卡片连接路径最多两个转弯，支持提示、洗牌和倒计时
- 消消乐：滑动交换相邻卡片，三个及以上相同卡片消除，支持下落、连锁和特殊卡片
- 两种游戏各有 15 个关卡，首关解锁，通关后解锁下一关
- GitHub Pages 自动构建和发布

## 治愈系动画

输出为 **512 × 512 的静态透明 PNG**，不是视频。支持 JPG、PNG、WebP，每张最多 25 MB、6400 万像素。建议选择主体清晰、遮挡少的照片。

### 在线版（默认）

直接打开[创建页](https://blairlily2006-glitch.github.io/Match-3-Game/#/create)，选择笔触和照片，点「开始重绘」。也可拖入照片自动重绘。无需邀请码，不用启动 Windows 程序，分享者的电脑可以关机。照片在访问者自己的手机或电脑浏览器内处理，不上传。

创建页会提前并行加载压缩的抠图、五官定位、重绘模型和运行时，共约 4 MB。处理时保持页面打开。无需 OffscreenCanvas 或原生 gzip 解压，不支持 SIMD 时自动使用普通 WebAssembly。浏览器可以直接解码的 HEIC/HEIF 也可导入。首次耗时受网速和设备性能影响；同一创建页复用模型，最近一张照片调整笔触、强度或轮廓时可复用完整推理结果。

下载中断自动重试一次，每批照片共享 10.5 秒的模型加载等待时间。抠图不可用时保留全景，人脸定位不可用时不调整五官，动画模型、Worker 或 WebAssembly 不可用时自动切换内置轻量重绘。每张结果标明实际使用的模式。网络恢复后可重新生成。轻量模型由 `server/trainBrush.mjs` 使用项目内 10 张公开素材离线训练，学习 FacePortrait V2 的局部着色，不使用上传照片。

原始权重放在 `models/`，不随网站发布。Vite 启动或构建时，`server/packModels.ts` 将三份固定 ONNX 图转成专用算子序列，量化卷积权重，用 gzip 压缩模型和运行时。浏览器以 160 像素抠图，以 256 像素定位五官和重绘，结合原图合成为 512 × 512 的 PNG。

在线版可选「保留全景」或用 U²-NetP 自动分离主体，已有透明背景时保留原抠图。FacePortrait V2 做动画风格迁移，结合原图取色和画布笔触合成。YuNet 检测到清晰单人脸时，会根据五官位置局部调整原图比例，不套用固定头像。在线版不是扩散生成，不会额外创作场景或角色。遮挡、侧脸及复杂轮廓可能影响识别。模型及运行时来源如下，上游许可文件见 [public/models](public/models)，再分发或商用前请核对相应权重的授权。

- [U²-Net](https://github.com/xuebinqin/U-2-Net) 的 [rembg U²-NetP ONNX 版](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx)。
- [FacePortrait V2](https://github.com/bryandlee/animegan2-pytorch) 的 [512 像素 ONNX 转换版](https://github.com/Kazuhito00/AnimeGANv2-ONNX-Sample/blob/1597c3ad45b2db87e1ac4944ee62cfdb30d0670d/model/face_paint_512_v2_0.onnx)。
- [OpenCV Zoo YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) 的 `face_detection_yunet_2023mar.onnx`。
- 构建时通过 [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 解析模型。浏览器使用 [TensorFlow.js](https://github.com/tensorflow/tfjs)（Apache 2.0）的单线程 WebAssembly 后端。

### Windows 本机版

准备 Windows x64、Node.js 24 x64（含 npm）及支持 Vulkan 的显卡驱动。建议 16 GB 内存、6–8 GB 显存，至少留出 5 GB 磁盘空间。实测为 Windows 11、RTX 4060 Laptop 8 GB、Chromium。

下载并解压整个仓库。以下入口共享依赖和模型，首次运行需联网，请等第一张转换完成后再离线使用。

1. **直接拖图**：把一张或多张照片拖到 `拖图转换-蜡笔绘本.cmd` 或 `拖图转换-复古平涂.cmd` 上。结果保存到原图旁的 `治愈系动画` 文件夹，重名自动编号，不覆盖原图或已有结果。
2. **本机网站**：双击 `启动本机网站.cmd`，保持窗口开启，访问 `http://127.0.0.1:5173/create`。选择笔触，拖入照片即自动转换。用「选择照片」或「拍一张」导入时可先调整主体和参数，再点「开始重绘」。电脑拍照需允许浏览器使用摄像头，拍照或关闭预览后即释放摄像头。触屏设备使用系统相机入口。
3. **制作卡组**：单张可对比、重画、下载或收藏。凑齐 6–12 张后保存卡组，进入连连看或消消乐。已保存的旧风格素材和卡组仍可用。

本机进程通过同源环回接口接收照片并执行推理，不使用在线生成服务或 API Key。图片不传给模型下载源，临时文件在任务结束时清理。下载、校验、模型加载和采样状态来自实际任务，网站取消批次时会保留已完成的图片。请勿同时启动多个转换任务。

### Windows 版原理与限制

IS-Net 分离主体，保留已有透明抠图；等比裁剪居中后，CLIP 在有限类别中识别主体。DreamShaper 8 使用图生图扩散，ControlNet Canny 引导结构，最后再次分割插画并结合原始轮廓输出透明背景。无法分离主体时会提示换图。多人、细发、细线、透明物件和复杂背景可能出现误抠。扩散会改变脸部、颜色和小细节；识别不准可手动指定主体，相似度不足可降低重绘强度或提高轮廓保留。细节步数是完整采样计划，实际采样步数还取决于重绘强度。

首次重绘从 GitHub 和 Hugging Face 下载约 3.22 GB 到 `%LOCALAPPDATA%\BubblePlay\diffusion-v1`，支持断点续传和 SHA-256 校验。模型不打包进 Git 仓库或网页。固定文件和校验值见 `server/modelCache.ts`。使用及再分发前请核对各项目及权重的授权：

- [IS-Net 通用分割模型](https://github.com/danielgatis/rembg/releases/tag/v0.0.0)，约 179 MB；[DIS 项目](https://github.com/xuebinqin/DIS)。
- [CLIP ViT-B/32 量化 ONNX](https://huggingface.co/Xenova/clip-vit-base-patch32)，约 154 MB。
- [DreamShaper 8](https://huggingface.co/Lykon/DreamShaper)，SD 1.5，约 2.13 GB。单文件仓库标记为 `other`，[对应 Diffusers 模型卡](https://huggingface.co/Lykon/dreamshaper-8) 标记为 CreativeML OpenRAIL-M。
- [ControlNet v1.1 Canny](https://huggingface.co/lllyasviel/control_v11p_sd15_canny)，原版标记 OpenRAIL，使用 [FP16 转换版](https://huggingface.co/comfyanonymous/ControlNet-v1-1_fp16_safetensors)，约 723 MB。
- [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1282-96eeca1)，MIT，Windows Vulkan x64 压缩包约 33 MB。

### 开发运行

在仓库根目录运行：

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

打开终端打印的地址，默认是 `http://127.0.0.1:5173/`。本机推理需要 Vite dev 或 preview 的本机进程，不依赖浏览器 WebGPU。

## 项目结构

- `src/main.tsx`：React 入口和路由模式
- `src/app/AppShell.tsx`：共享导航、音效和应用壳
- `src/app/routes.tsx`：页面路由
- `src/pages/CreateDeckPage.tsx`：照片导入和卡组创建
- `src/pages/DeckPages.tsx`：卡组库、工坊和卡组详情
- `src/pages/LinkGamePages.tsx`：连连看关卡地图、游戏和结算
- `src/pages/Match3GamePage.tsx`：消消乐关卡地图、游戏和结算
- `src/data/healingAnime.ts`：独立 Skill 配置、提示词与参数范围
- `src/data/browserRedraw.ts`、`src/data/redraw.worker.ts`：在线版设备端模型加载、推理和透明卡片合成
- `src/data/localDiffusion.ts`、`server/diffusion.ts`：浏览器客户端与同源环回接口
- `server/subject.ts`、`server/structure.ts`：主体分割、分类、透明合成与轮廓引导
- `server/cli.ts`、`server/redraw.ts`、`server/modelCache.ts`：拖图入口、共享重绘流程和模型缓存
- `src/components/MaterialLibrary.tsx`：个人素材库、素材选择和 PNG 下载
- `src/data/database.ts`：IndexedDB 本地数据存储
- `src/games/`：连连看、消消乐和关卡逻辑
- `src/styles.css`：主题样式和手机、平板、电脑端响应式布局
- `tests/`：单元测试和 Playwright 三端测试

数据保存在当前浏览器的当前来源下，不会自动跨设备同步。为了兼容之前的本地版本，IndexedDB 数据库仍使用 `momo-play` 名称。

保存卡组时，原图与卡片图独立写入当前浏览器。删除个人素材不会影响已保存的卡组。旧卡组不会被重新处理或覆盖。清除网站数据会同时删除本机保存的照片、素材、卡组和进度。

## GitHub Pages

### 可选：用邀请链接连接 Windows 显卡

普通线上重绘无需以下步骤。仅在希望使用 Windows 扩散模型时，才需通过专用邀请链接连接显卡。

1. 在符合上方本机版要求的电脑上双击 `启动线上重绘.cmd`。首次启动会下载并校验 Cloudflare 隧道工具。保持窗口开启、电脑联网且不休眠。
2. 在这台电脑上打开 `http://127.0.0.1:5188/`。手机扫描二维码，或将「复制邀请链接」得到的链接私发给可信的朋友。也可以在电脑上点「打开线上重绘」。
3. 在邀请页上点「连接 AI」，选择笔触和照片，点「开始重绘」。配对仅保留在当前标签页内，刷新后回到设备端 AI，需要远程版时重新打开邀请链接。
4. 用完在电脑的配对页点「停止线上重绘」。关闭网页或点「断开连接」不会关闭电脑上的服务。每次重新启动服务都会生成新邀请，旧邀请失效。

**隐私与限制**：持有邀请的人可以使用这台电脑的显卡，请勿公开二维码、配对码或邀请链接。点「开始重绘」「重画」或重试时，原图会经 Cloudflare 传至配对电脑，结果沿原路返回。普通导入不上传。临时隧道适合小范围试用，不能保证持续可用。远程任务按顺序处理，请勿同时运行其他本机重绘任务。

两种模式均可用原图或「导入成品 PNG」制作卡组。本机版和线上版的浏览器存储彼此独立，照片、素材与进度不会推送到仓库。

### 发布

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

在线版测试默认执行真实浏览器模型推理。Windows Vulkan 扩散测试默认跳过。先准备 `portrait.jpg`、`cat.jpg`、`earphones.jpg`、`fruit.jpg`、`dog.jpg`、`burger.jpg` 六张本地样片，缓存好模型后在 PowerShell 中运行：

```powershell
$env:HEALING_PHOTOS = '样片目录的绝对路径'
npm run test:ui -- healing.spec.ts --project=desktop
```
