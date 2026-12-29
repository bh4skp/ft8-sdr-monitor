# FT8 SDR Monitor (Windows & macOS)

内置 **WebSDR / KiwiSDR** 网页、**无虚拟声卡静默抓流**、**实时网络延时自动矫正**与本地 **WSJT-X `jt9` FT8 自动解码** 的一体化跨平台桌面应用（Electron + Vite + React + TypeScript）。

## 前置条件

1. **Node.js 18+**（推荐 v20+）
2. **WSJT-X**（用于提供本地 `jt9` 解码引擎）：
   - **Windows**：默认自动检测 `C:\WSJT\wsjtx\bin\jt9.exe`（也会自动扫描 `Program Files` 与系统 `PATH`）
     - 验证：`C:\WSJT\wsjtx\bin\jt9.exe -h`
   - **macOS**：默认读取 `/Applications/wsjtx.app/Contents/MacOS/jt9`
     - 验证：`/Applications/wsjtx.app/Contents/MacOS/jt9 -h`
   - 若安装路径不同，可点击应用右上角 `jt9` 状态按钮，通过 **“浏览...”** 选择 `jt9.exe` / `jt9`，或设置环境变量 `WSJTX_JT9_PATH`。

## 快速启动（Windows & macOS 通用）

```bash
cd ft8-sdr-monitor
npm install
npm run dev
```

生产构建与运行：

```bash
npm run start
```

## 打包安装程序

### Windows（生成 `.exe` 安装包 + 免安装便携版）

在 Windows 终端中运行：

```bash
npm install
npm run dist:win
```

输出文件位于 `release/` 目录：
- `FT8 SDR Monitor-0.1.0-x64-nsis.exe`（标准安装程序，支持自定义目录与桌面快捷方式）
- `FT8 SDR Monitor-0.1.0-x64-portable.exe`（单文件便携版，双击即用）

若只需便携版，可运行：

```bash
npm run dist:win-portable
```

### macOS（生成 `.dmg`）

```bash
npm run dist:mac
```

## 核心特性

- **预置常用大站**：KFS WebSDR (`http://websdr1.kfsdr.com:8901/`)、Northern Utah WebSDR (`http://websdr1.sdrutah.org:8901/`)、Twente WebSDR、KFS KiwiSDR，支持自定义 URL。
- **FT8 波段一键调谐**：`40m (7074)`、`30m (10136)`、`20m (14074)`、`17m (18100)`、`15m (21074)`、`12m (24915)`、`10m (28074)`，自动切换 USB 模式与通带。
- **彻底静默抓流**：在 `<webview>` preload 中拦截 Web Audio API 与 `<audio>`，默认 `GainNode = 0` 静音（不影响系统其他软件声音），支持一键切换监听，并在静音节点前实时分流采集 PCM（优先 `AudioWorkletNode`，HTTP 页面自动降级 `ScriptProcessorNode`）。
- **实时网络延时自动矫正**：内置 60 秒连续时间戳环形缓冲，支持自动粗搜索（`-2s ~ +12s`）与基于解码 `DT` 中位数的闭环跟踪，确保高延迟 WebSDR/KiwiSDR 也能准确解码，并支持顶部一键手动微调。
- **实时解码表**：显示 `UTC / dB / DT / Freq / Message`，高亮 `CQ` 呼叫，支持仅看 CQ、自动滚动与清空。
