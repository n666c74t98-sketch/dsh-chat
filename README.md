# DSH Desktop Chat

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)](#)
[![Download](https://img.shields.io/github/v/release/n666c74t98-sketch/dsh-chat?label=download&color=blue)](https://github.com/n666c74t98-sketch/dsh-chat/releases/latest)

![screenshot](docs/screenshot.png)

一个挂在 macOS 菜单栏上的小聊天窗，用来跟 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 里的 agent 对话——不用开主窗口。

窗口可以自由拖动、置顶悬浮，`⌥Space` 随时呼出。


## 它是什么

原生壳（Swift）负责三件事：菜单栏图标、全局热键、WebSocket 连接。
界面全部是 `Resources/chat.html`，一个自包含页面。

**所以改外观只改 HTML，不用重新编译。**

## 协议说明

本客户端实现的是 `dsh-plugin-mobile-gateway` 插件定义的双向 WebSocket 协议（`dsh-mobile-v1`），
也就是官方移动 App 用的那套。**它不是 DeepSeek Harness 的官方接口**，
协议可能随插件版本变化，本项目不保证兼容。

配对与鉴权流程：

1. 在 DSH 的「移动设备 → 连接与配对」里生成配对二维码
2. 复制二维码下面那串（base64），粘进小窗首次启动的输入框
3. 客户端用它换取长期 device token，之后每次连接带 `Authorization`
4. token 存在 UserDefaults，重装或撤销后需重新配对

详细帧格式见插件的 `PROTOCOL.md`。

## 下载安装

不打算自己编译的话，去 [Releases](https://github.com/n666c74t98-sketch/dsh-chat/releases/latest) 下载 `DSHChat-x.y.z.zip`，
解压后拖进「应用程序」。首次打开若被系统拦截，右键 → 打开。

## 构建

需要 macOS 和 Xcode 命令行工具（`xcode-select --install`），不需要 Xcode 本体。

```bash
./build.sh
open ~/Applications/DSHChat.app
```

产物是一个不签名的本地 app，第一次运行若被拦，右键 → 打开。

## 使用

- `⌥Space` 呼出／收起
- Enter 发送，Shift+Enter 换行
- 标题栏可拖动，拖到哪记到哪
- 左下「＋」新开一个会话（会断开上下文）

## 可以改的地方

`Sources/main.swift` 顶部有一个 `Config`：

```swift
enum Config {
    static let appTitle = "April"          // 窗口显示的名字
    static let defaultSize = NSSize(...)   // 默认尺寸
    static let miniHint = "<ui:mini> ..."  // 每条消息附带的隐形提示，置空关闭
    static let hotKeyModifiers = .option   // 热键修饰键
}
```

`miniHint` 值得说一下：它会被附加在每条消息末尾，让 agent 在小窗里用口语短句回答，
而不是输出一篇文章。不需要就置成空字符串。

界面里的名字、头像在 `Resources/chat.html` 里，搜 `April` 就能找到。

## 已知限制

- **DSH 必须开着**，这个窗口只是另一个输入框，脑子在 DSH 里
- 小窗与 DSH 主窗口是**两个独立会话**，上下文不互通
- token 明文存在 UserDefaults，不是 Keychain
- 只支持 macOS
- 客户端固定连 `127.0.0.1`，同机使用；不支持把窗口跑在另一台机器上连过来

## 目录

```
Sources/main.swift    原生壳：菜单栏、热键、WebSocket
Resources/chat.html   界面与交互
build.sh              编译打包
tools/probe.mjs       命令行探针，用来验证协议是否通
```

## License

本项目采用 [MIT 许可证](LICENSE)，可自由使用、修改、分发，包括商业用途。

简单说三件事：

- **可以**拿去改、拿去卖、拿去闭源集成
- **需要**保留版权声明和许可证文本
- **不承担**任何担保责任

如果这个项目对你有用，点个 Star 就是最好的支持。
