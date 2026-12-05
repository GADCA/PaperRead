<div align="center">

<img src="icon.png" alt="PaperThink Logo" width="64" height="64" />

# PaperThink

**面向科研 LaTeX 论文的本地阅读、双语精读与 AI 协作润色工作台**

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Runtime%20Dependencies-0-2f6feb)]()
[![Local First](https://img.shields.io/badge/Local--First-Privacy%20Safe-1f883d)]()

</div>

---

PaperThink 是一个**零第三方运行依赖、开箱即用**的本地 Web 应用。它直接解析你的 LaTeX 论文工程（支持多文件 `\input`、离线 KaTeX 公式、图表、算法块与参考文献编号），将**中英逐句对照阅读**、**单句/整段批注与 AI 协作审阅**、**安全一键合入 `.tex`**、**版本 Diff 对比**以及**写作时长统计**集成在同一个安静清爽的界面中。

## 核心特性

### 1. 原生 LaTeX 解析与离线排版
- **多文件工程支持**：自动递归定位 `main.tex` 及 `\input` / `\include` 子文件，完整解析 `article` / `elsarticle` / IEEE 等模板的标题、作者、单位、摘要、关键词、定理/引理与算法伪代码（`algorithm` / `algpseudocode`）。
- **离线公式与引用**：内置 KaTeX 离线渲染行内与行间公式；自动结合 `.bib`、`.bbl`、`thebibliography` 与 `.aux` 还原全文统一的参考文献 `[n]` 与交叉引用编号。
- **插图与目录导航**：支持 PNG / JPG / SVG / WebP 及 PDF 插图自动转存缓存；支持可拖拽三栏布局、浅色/深色主题、正文/界面双档字号与「聚焦小节」专注阅读模式。

### 2. 中英双语对照与即时划词
- **逐句对齐联动**：段落级中英对照与逐句悬停高亮联动；支持失败句一键点击重试，译文按句本地缓存避免重复消耗 Token。
- **精准划词与词典**：选中短语或句子即时弹出上下文译文；选中单个英文词自动查词典（音标、词性、领域释义）；选中任意片段时底部低调显示实时词数与字符数。

### 3. 单句 / 整段批注与 AI 安全协作润色
- **非侵入式 AI 审阅协议**：在正文中右键任意句子做单句批注（或整段批注），一键复制审阅指令交给任意外部 AI 助手。AI 仅将建议写入 `.paperread/annotations.json`（**绝不直接改写你的 `.tex` 源码**），PaperThink 自动热更新并用蓝色高亮框标出待审句子。
- **双栏对照、微调与一键合入**：批注弹窗左右分栏两端对齐展示中英文、KaTeX 公式与全文一致的参考文献编号，并支持逐句悬停高亮、红删绿增 Diff、手动微调原始 LaTeX 与一键「认可并合入正文」（每次合入前自动留存原始初稿与滚动备份，随时可撤回）。
- **内容感知重定位**：结合源文件、正文内容及相邻句定位批注，支持一次合入涉及多句时逐句显示修改标记。原文被删除或有多处相同内容时，无法确认位置的批注会在列表里注明，仍可查看原始意见和审阅记录。
- **定稿清痕与永久复盘档案**：一轮修改完成后点击「定稿清痕」即可归档并恢复清爽页面；全过程逐句修改记录（原文 → 每轮意见 → AI 回复 → 最终定稿）永久保留在 `.paperread/history/review-cases.json`，便于完稿后统一复盘写作偏好。

### 4. 版本对比、论文对话与专注统计
- **版本 Diff**：与 Git 历史提交或项目内任意 `.tex` 对比，支持词级红删绿增、「只显示改动段落」与「仅看改后内容」。
- **右侧论文对话**：基于当前论文上下文与选中片段进行流式问答，支持公式自适应排版（对话仅存于内存，不落盘）。
- **前台专注统计**：从主页右上角的「统计」打开「今日 / 本月 / 全部」写作时长、24 小时时段分布曲线与 365 天使用活动热力图（仅在窗口可见且近期有操作时计时）。最近打开列表里的工程支持右击设置显示别名。

---

## 快速开始

首次打开 PaperThink，可以选择「开始导览」，用内置的电机控制样板论文练习目录跳转、中英对照、批注审批和版本对比。每次导览都会打开一份独立练习稿，样板译文和审阅建议可离线体验。完成当前操作后自动进入下一步，也可以手动跳过或关闭导览提示音。首页右上角的「帮助」菜单可重播「新手导览」，也可打开完整「使用说明」。

### 环境要求
- **Node.js 18+**（无需 `npm install`，所有运行时与离线前端资源均已内置）
- 可选：`pdftoppm` / `pdftocairo`（用于自动将 PDF 插图转为 PNG 预览）

### 启动方式

**Windows 桌面程序（x64）**

从工程目录在 PowerShell 中运行 `.\tools\build-windows.ps1`，生成 `dist\windows\PaperThink.exe` 和配套文件。双击即可在 PaperThink 独立窗口中打开，需有 Microsoft Edge WebView2 Runtime。运行 `.\tools\install-windows.ps1` 可为当前用户安装，并把带内嵌图标的 `PaperThink.exe` 放到桌面。打包时自带 Node.js，启动时自动管理本地服务。

修改页面或 Node 后端后，运行 `.\tools\publish-windows-app.ps1` 可发布应用内容。程序下次启动时读取新版本，已经打开的窗口继续使用启动时的版本。改动 Windows 启动界面、窗口行为、DPI、程序图标或内置运行时后，才需要重建桌面程序。运行 `.\tools\install-windows.ps1 -AfterExit` 可等当前程序关闭后再更新。

旧版升级到 PaperThink 后会继续使用现有的 WebView2 用户配置和 `.paperread` 数据目录，最近工程、设置、写作统计及论文批注可以继续使用。

**Windows 浏览器版**
直接双击根目录的 [`start-paperthink.bat`](start-paperthink.bat)，自动启动本地服务并在浏览器打开 `http://127.0.0.1:4318`。

从工程目录在 PowerShell 中运行 `.\tools\update-windows-shortcut.ps1`，可创建或刷新桌面上的 `PaperThink.lnk`。如果你通过 Edge 或 Chrome 将 PaperThink 安装为应用，请在本地服务运行时打开已安装的应用，让浏览器读取新版图标。

替换 `icon.png` 后，可以运行 `python tools/build-icons.py`（需 Pillow）重新生成网站和 Windows 图标。

**命令行启动（Windows / macOS / Linux）**
```bash
# 启动本地服务并自动打开浏览器
npm start
# 或直接运行
node server.js --open

# 常用参数
node server.js --port 8080 --open                 # 指定端口（默认 4318，冲突时自动顺延）
node server.js --project "/path/to/paper" --open  # 启动并直接打开指定论文工程
```

### 配置翻译与 AI 对话（可选）
纯阅读、批注与 Diff 无需配置任何 API Key。如需使用中英翻译与右侧对话，点击顶栏齿轮图标进入 **设置**：
- 支持任意 **OpenAI 兼容接口**（默认地址 `https://api.deepseek.com`，默认模型 `deepseek-flash`）。
- API Key 可在设置中直接填写（掩码存储于用户目录，绝不写入本仓库），留空时自动读取系统环境变量 `DEEPSEEK_API_KEY`。

---

## AI 协作审阅工作流

```text
1. 右键句子 / 点击段落记下修改想法
        ↓
2. 点顶栏「复制 AI 审阅指令」发给你的 AI 助手
   （AI 阅读 .paperread/AI_REVIEW_GUIDE.md 并将方案写入 annotations.json）
        ↓
3. PaperThink 自动热更新，蓝框标出待审句子 → 悬停对比 Diff / 微调 / 一键合入正文
        ↓
4. 全部审定后点「定稿清痕」归档本轮并恢复清爽页面（修改档案永久留存供复盘）
```

---

## 数据存储与隐私

所有个人配置、统计与论文数据均保存在本程序目录之外，**不会污染仓库代码**：

| 路径 | 用途 |
|---|---|
| `~/.paperread/settings.json` | 全局设置与可选 API Key（本地私有） |
| `~/.paperread/usage-stats.json` | 前台写作时长、24 小时分布与年度活动记录 |
| `<论文目录>/.paperread/annotations.json` | 当前轮次批注与 AI 审阅回复 |
| `<论文目录>/.paperread/history/review-cases.json` | 全过程逐句修改永久档案 |
| `<论文目录>/.paperread/originals/` & `backups/` | 原始初稿（永不覆盖）与每次合入前快照 |
| `<论文目录>/.paperread/translation-cache.json` | 论文句级翻译缓存 |

---

## 项目结构与开发命令

```text
PaperThink/
├── server.js             # 本地 HTTP 服务入口
├── start-paperthink.bat  # Windows 一键启动脚本
├── client.js             # 前端构建产物（由 tools/build-client.mjs 生成）
├── lib/host/             # Node ESM 后端（LaTeX 解析、Diff、Git、批注、翻译、统计、KaTeX）
├── src/client/           # 前端模块源码（无 JSX 编译依赖）
├── vendor/               # 离线内置 React 18 与 KaTeX 资源
├── locale/               # 中英文界面文案
├── fixtures/             # 示例论文测试夹具
└── tools/                # 构建、静态检查、Hook 审计与自动化测试脚本
```

```bash
npm run build        # 修改 src/client/*.js 后重新打包 client.js
npm run check        # 构建并校验全部源码语法
npm run test:unit    # 运行后端单元测试（LaTeX / Diff / Git / 批注 / 图表 / 翻译 / 对话）
npm run test:client  # 运行前端 Hook 静态审计 + React 18 真实渲染冒烟测试
```
