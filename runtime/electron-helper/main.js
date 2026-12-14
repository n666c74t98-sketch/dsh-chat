// DSH Chat · Electron 小窗（由插件拉起）
// 常驻菜单栏，不自动开窗；点托盘图标显示/隐藏。
const path = require("node:path");
const fs = require("node:fs");
const { app, BrowserWindow, Menu, Tray, nativeImage, globalShortcut } = require("electron");

const url = process.env.DSH_CHAT_URL;
const winFile = process.env.DSH_CHAT_WINDOW_FILE;

function loadBounds() { try { return JSON.parse(fs.readFileSync(winFile, "utf8")); } catch { return null; } }
function saveBounds(b) { try { fs.writeFileSync(winFile, JSON.stringify(b), "utf8"); } catch {} }

let win = null;
let tray = null;

function createWindow() {
  const saved = loadBounds();
  win = new BrowserWindow({
    width: saved?.width ?? 420,
    height: saved?.height ?? 600,
    ...(Number.isFinite(saved?.x) && Number.isFinite(saved?.y) ? { x: saved.x, y: saved.y } : {}),
    minWidth: 320, minHeight: 360,
    title: "DSH Chat",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 14, y: 15 },
    backgroundColor: "#e9f0ff",
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setAlwaysOnTop(true, "floating");
  win.loadURL(url);

  // 关窗 = 藏起来，进程留在菜单栏
  win.on("close", (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
  const persist = () => { try { saveBounds(win.getBounds()); } catch {} };
  win.on("resize", persist);
  win.on("move", persist);
}

function toggle() {
  if (!win) createWindow();
  if (win.isVisible()) { win.hide(); return; }
  win.show();
  win.focus();
  win.webContents.executeJavaScript('document.getElementById("input") && document.getElementById("input").focus();').catch(() => {});
}

app.whenReady().then(() => {
  if (app.dock) app.dock.hide();
  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, "trayTemplate.png");
  const icon = nativeImage.createFromPath(iconPath);
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip("DSH Chat");
  tray.on("click", toggle);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示 / 隐藏 DSH Chat", click: toggle },
    { type: "separator" },
    { label: "退出", click: () => { app.isQuitting = true; app.quit(); } },
  ]));

  createWindow();

  // 全局快捷键 ⌥Space：显示 / 隐藏
  const ok = globalShortcut.register("Option+Space", toggle);
  if (!ok) console.warn("[dsh-chat] 快捷键 ⌥Space 注册失败");

  // 不自动显示：等用户按快捷键或点菜单栏
});

app.on("will-quit", () => { globalShortcut.unregisterAll(); });

app.on("before-quit", () => { app.isQuitting = true; });
app.on("window-all-closed", (e) => { /* 常驻托盘，不退出 */ });
