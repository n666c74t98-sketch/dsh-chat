import Cocoa
import WebKit
import Carbon.HIToolbox

// MARK: - 可改的几处
enum Config {
    /// 窗口与标题栏上显示的名字
    static let appTitle = "April"
    /// 窗口默认尺寸
    static let defaultSize = NSSize(width: 400, height: 560)
    static let minSize = NSSize(width: 320, height: 360)
    /// 每次发送时附在消息末尾的隐形提示。
    /// 让回复更像聊天而不是文档；置空即可关闭。
    static let miniHint = "<ui:mini> 这是桌面小窗的即时对话。像微信聊天那样回应：口语、简短，通常一到三句；不要标题、表格、编号清单，也不要长篇解释，除非我明确要求。"
    /// 全局热键修饰键（.option 表示 ⌥Space）
    static let hotKeyModifiers: NSEvent.ModifierFlags = .option
}


// MARK: - 拖动条
// WKWebView 会吞掉鼠标按下，窗口背景拖动对它无效；-webkit-app-region 也只有 Electron 认。
// 所以在 HTML 标题栏上盖一条透明原生视图，自己接管拖动。
final class DragBar: NSView {
    override var mouseDownCanMoveWindow: Bool { true }
    override func mouseDown(with event: NSEvent) {
        window?.performDrag(with: event)
    }
}

// MARK: - 网关客户端
final class Gateway: NSObject, URLSessionWebSocketDelegate {
    var task: URLSessionWebSocketTask?
    weak var web: WKWebView?
    var deviceId: String
    var token: String? { didSet { UserDefaults.standard.set(token, forKey: "token") } }
    var publicUrl: String? { didSet { UserDefaults.standard.set(publicUrl, forKey: "publicUrl") } }
    var sessionId: String?

    override init() {
        let d = UserDefaults.standard
        deviceId = d.string(forKey: "deviceId") ?? UUID().uuidString
        d.set(deviceId, forKey: "deviceId")
        super.init()
        token = d.string(forKey: "token")
        publicUrl = d.string(forKey: "publicUrl")
        sessionId = d.string(forKey: "sessionId")
    }

    private func push(_ obj: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: obj),
              let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web?.evaluateJavaScript("window.dshFromNative(\(json.debugDescription));", completionHandler: nil) }
    }

    private func pushState(_ s: String) {
        DispatchQueue.main.async { self.web?.evaluateJavaScript("window.dshNativeState('\(s)');", completionHandler: nil) }
    }

    func connect(pairCode: String? = nil) {
        guard let urlStr = publicUrl else { return }
        // 本机客户端：一律连回环。配对时拿到的可能是局域网 IP，
        // 路由器换地址后旧 IP 就失效了（192.168.10.2 → .3 这类）。
        var url = URL(string: urlStr) ?? URL(string: "ws://127.0.0.1:3081/ws/mobile")!
        if var comps = URLComponents(url: url, resolvingAgainstBaseURL: false) {
            comps.host = "127.0.0.1"
            url = comps.url ?? url
        }
        var req = URLRequest(url: url)
        var protos = ["dsh-mobile-v1"]
        if let code = pairCode {
            protos.append("dsh-pair.\(code)")
        } else if let t = token {
            req.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization")
            protos.append("dsh-auth.\(t)")
        } else { return }
        protos.append("dsh-device.\(deviceId)")
        req.setValue(deviceId, forHTTPHeaderField: "X-DSH-Device-ID")
        req.setValue(protos.joined(separator: ", "), forHTTPHeaderField: "Sec-WebSocket-Protocol")

        let t = URLSession.shared.webSocketTask(with: req)
        task = t
        t.resume()
        pushState("open")
        listen(t)
    }

    private func listen(_ t: URLSessionWebSocketTask) {
        t.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .failure(let e):
                self.pushState("error")
                self.push(["type": "error", "message": e.localizedDescription])
            case .success(let msg):
                switch msg {
                case .string(let s):
                    if let d = s.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                        self.handle(o)
                        self.push(o)
                    }
                case .data(let d):
                    if let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                        self.handle(o); self.push(o)
                    }
                @unknown default: break
                }
                self.listen(t)
            }
        }
    }

    private func handle(_ o: [String: Any]) {
        // 服务端有的帧只有 kind 没有 type，两边都要认
        let t = (o["type"] as? String) ?? (o["kind"] as? String) ?? ""
        if t == "paired", let tok = o["token"] as? String { token = tok }
        if t == "sent", let sid = o["sessionId"] as? String {
            sessionId = sid
            UserDefaults.standard.set(sid, forKey: "sessionId")
        }
    }

    func send(_ text: String) {
        let hint = Config.miniHint.trimmingCharacters(in: .whitespacesAndNewlines)
        let text = hint.isEmpty ? text : text + "\n\n" + hint
        var f: [String: Any] = ["type": "message", "text": text]
        if let sid = sessionId { f["sessionId"] = sid }
        guard let d = try? JSONSerialization.data(withJSONObject: f),
              let s = String(data: d, encoding: .utf8) else { return }
        task?.send(.string(s)) { _ in }
    }

    func pair(with raw: String) {
        let norm = raw.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        var padded = norm
        while padded.count % 4 != 0 { padded += "=" }
        guard let data = Data(base64Encoded: padded),
              let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let url = o["publicUrl"] as? String,
              let code = o["pairingCode"] as? String else {
            push(["type": "error", "message": "配对字符串无法解析"])
            return
        }
        publicUrl = url
        connect(pairCode: code)
    }
}

// MARK: - App
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var statusItem: NSStatusItem!
    var window: NSWindow!
    var web: WKWebView!
    let gateway = Gateway()

    func applicationDidFinishLaunching(_ n: Notification) {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let btn = statusItem.button {
            btn.image = NSImage(systemSymbolName: "bubble.left.and.bubble.right.fill", accessibilityDescription: Config.appTitle)
            btn.action = #selector(toggle)
            btn.target = self
        }

        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(self, name: "dsh")
        web = WKWebView(frame: NSRect(origin: .zero, size: Config.defaultSize), configuration: cfg)
        gateway.web = web

        // 独立悬浮窗：可拖动、可缩放、始终在最前
        window = NSWindow(contentRect: NSRect(origin: .zero, size: Config.defaultSize),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = Config.appTitle
        window.titlebarAppearsTransparent = true
        window.standardWindowButton(.zoomButton)?.isHidden = true
        window.titleVisibility = .hidden
        window.isMovableByWindowBackground = true
        window.level = .floating
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        window.minSize = Config.minSize

        // contentView = 容器：webview 铺满，顶部 44pt 盖一条拖动条（高度与 HTML header 一致）
        let container = NSView(frame: NSRect(origin: .zero, size: Config.defaultSize))
        web.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(web)
        let dragBar = DragBar()
        dragBar.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(dragBar)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: container.topAnchor),
            web.bottomAnchor.constraint(equalTo: container.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            dragBar.topAnchor.constraint(equalTo: container.topAnchor),
            dragBar.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            dragBar.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            dragBar.heightAnchor.constraint(equalToConstant: 44),
        ])
        window.contentView = container
        window.isReleasedWhenClosed = false
        window.setFrameAutosaveName("AprilChatWindow")
        if !window.setFrameUsingName("AprilChatWindow") { window.center() }

        let html = Bundle.main.bundlePath + "/Contents/Resources/chat.html"
        let url = URL(fileURLWithPath: html)
        web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        web.navigationDelegate = self

        registerHotKey()

        // 启动即显示
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    var hotKeyRef: EventHotKeyRef?

    func registerHotKey() {
        var gid = EventHotKeyID(signature: OSType(0x41505254), id: 1)
        RegisterEventHotKey(UInt32(kVK_Space), UInt32(optionKey), gid,
                            GetApplicationEventTarget(), 0, &hotKeyRef)
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard),
                                 eventKind: UInt32(kEventHotKeyPressed))
        let selfPtr = Unmanaged.passUnretained(self).toOpaque()
        InstallEventHandler(GetApplicationEventTarget(), { _, _, userData -> OSStatus in
            guard let userData else { return noErr }
            let d = Unmanaged<AppDelegate>.fromOpaque(userData).takeUnretainedValue()
            DispatchQueue.main.async { d.toggle() }
            return noErr
        }, 1, &spec, selfPtr, nil)
    }

    @objc func toggle() {
        if window.isVisible {
            window.orderOut(nil)
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            web.evaluateJavaScript("document.getElementById('input').focus();", completionHandler: nil)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.evaluateJavaScript("document.body.classList.add('native');", completionHandler: nil)
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        switch cmd {
        case "boot":
            if gateway.token != nil { gateway.connect() }
        case "pair":
            if let code = body["code"] as? String { gateway.pair(with: code) }
        case "send":
            if let text = body["text"] as? String { gateway.send(text) }
        case "newSession":
            gateway.sessionId = nil
        default: break
        }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
