# DSH Chat Window

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)](#)

![screenshot](docs/screenshot.png)

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 用的桌面悬浮聊天小窗：**不用开主窗口，⌥Space 呼出，聊完按掉**。

仓库根目录就是 **DSH 插件版**：在 DSH 进程里直接建会话、发消息，不用配对，不用第三方网关。

`standalone/` 里是旧版：独立 macOS 菜单栏 app（Swift + WKWebView），走 `dsh-plugin-mobile-gateway` 的配对协议，保留作参考。

## 插件版

### 装

需要 macOS 和 DSH 桌面版（0.2.3-alpha.2 上测过）。

**方式一：命令行装（推荐）**

```bash
dsh plugin --profile desktop add github:n666c74t98-sketch/dsh-chat
```

装完重启 DSH。

**方式二：手动挂载**

```bash
git clone https://github.com/n666c74t98-sketch/dsh-chat.git
ln -s "$PWD/dsh-chat" ~/.dsh/profiles/desktop/node_modules/dsh-chat-window
# 再在 ~/.dsh/profiles/desktop/package.json 的 dsh.profile.bundles 数组里加一项：
#   "dsh-chat-window"
```

重启 DSH。小窗默认不弹，按 **⌥Space** 呼出，再按收起。

### 它会连到哪个 DSH？

连的就是**你自己**的 DSH——插件跑在你本机的 DSH 进程里，
调的是内部的会话接口，不需要配对、不需要 token、不需要额外的插件。
装好重启，按 ⌥Space 就在你的 DSH 里开一个新会话（工作目录和预设可配，见下）。
换一台电脑再装一次，连的就是那台的 DSH。

### 用

- 按 **⌥Space** 显示 / 隐藏
- 菜单栏点气泡图标：显示 / 隐藏，右键菜单「退出」
- 窗口可拖、可缩放，位置会自动记住
- 「新会话」清空当前对话；不点就一直用同一个会话，重启 DSH 也记得
- 关窗口只是藏起来，进程留在后台

### 改

都可以改，不用动源码的：

在 `cordis.patch.yml` 里给插件加 `config`：

```yaml
- id: chat-window
  config:
    cwd: /path/to/workspace   # 新会话的工作目录，默认家目录
    agentPreset: standard     # 想用哪个 agent 预设就写哪个（如 april）
    hint: 用简短口语回答        # 追加在每条消息后面的隐形提示，不写则不发
```

界面名字、头像在 `ui/chat.html`，搜 `DSH Chat`。热键是 `runtime/electron-helper/main.js` 里的 `Option+Space`。

### 怎么工作的

- `lib/index.js` 宿主侧：注册 `/dsh-chat` 路由（匿名 + 随机 token 自校验）、用 `sessionController` 建会话发消息、转发 `session/event` 与 `agent/assistant-stream`，并拉起 Electron 小窗
- `runtime/electron-helper/main.js`：常驻菜单栏的 Electron 窗口，关窗只隐藏
- `ui/chat.html`：界面，fetch + SSE

数据在 `~/.dsh/chat-window-data/`（会话 id、token、窗口位置）。删除即重置。

### 已知限制

- 只支持 macOS
- 依赖 DSH 的插件接口，没有官方文档，DSH 升级可能改
- 会话和 DSH 主界面不互通
- 小窗默认不自动弹

## 独立版（standalone/）

旧的 macOS 菜单栏 app，Swift + WKWebView，走 mobile gateway 配对协议。装法、构建、协议见 `standalone/` 里的旧说明和 `build.sh`。

## License

MIT。见 [LICENSE](LICENSE)。
