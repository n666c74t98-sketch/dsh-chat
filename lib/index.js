// April 聊天窗 · DSH 插件宿主半侧
// 在 DSH 进程里注册路由、建会话、发消息、广播事件；再拉起一个 Electron 小窗当界面。
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

export const name = "chat-window";
export const inject = ["webServer", "sessionController"];

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const DATA_DIR = join(process.env.DSH_HOME || join(homedir(), ".dsh"), "chat-window-data");
const STATE_FILE = join(DATA_DIR, "state.json");
const WINDOW_FILE = join(DATA_DIR, "window.json");

function loadState() {
  try { return JSON.parse(readFileSync(STATE_FILE, "utf8")) ?? {}; } catch { return {}; }
}
function saveState(patch) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STATE_FILE, JSON.stringify({ ...loadState(), ...patch }, null, 2));
  } catch {}
}

export function apply(ctx, config = {}) {
  // 都可改：config.cwd 会话工作目录（默认家目录）、config.agentPreset 预设名、config.hint 小窗提示
  const cwd = config.cwd || homedir();
  const agentPreset = config.agentPreset || "";
  // 固定 token（存在本地），方便重启后接口地址不变
  let token = loadState().token;
  if (!token) { token = randomUUID().replace(/-/g, ""); saveState({ token }); }

  let sessionId = loadState().sessionId ?? null;
  const clients = new Set();

  function broadcast(obj) {
    const line = `data: ${JSON.stringify(obj)}\n\n`;
    for (const res of clients) {
      try { res.write(line); } catch {}
    }
  }

  // 会话事件转发
  ctx.on("session/event", (session, event) => {
    if (!sessionId || session.id !== sessionId) return;
    broadcast({ kind: "event", sessionId, event });
  });
  // 流式增量转发（frame 原样给页面，页面自己认）
  ctx.on("agent/assistant-stream", ({ agent, frame }) => {
    if (!sessionId || agent.session.id !== sessionId) return;
    broadcast({ kind: "stream", sessionId, frame });
  });

  async function ensureSession() {
    if (sessionId) return sessionId;
    const created = await ctx.sessionController.create({
      cwd,
      ...(agentPreset ? { agentPreset } : {}),
    });
    sessionId = created.sessionId;
    saveState({ sessionId });
    broadcast({ kind: "session", sessionId });
    return sessionId;
  }

  const miniHint = config.hint ?? "";

  async function sendText(text) {
    const sid = await ensureSession();
    const ac = new AbortController();
    await ctx.sessionController.prompt(
      { sessionId: sid, requestId: randomUUID(), content: [{ type: "text", text: miniHint ? text + "\n\n" + miniHint : text }] },
      ac.signal
    );
    return sid;
  }

  function readBody(req) {
    return new Promise((resolveBody, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > 2 * 1024 * 1024) { reject(new Error("body too large")); req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }

  function json(res, status, obj) {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(obj));
  }

  async function handler(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    if (url.searchParams.get("t") !== token) { res.writeHead(403); res.end("forbidden"); return; }

    if (path === "/dsh-chat/" || path === "/dsh-chat") {
      try {
        const html = readFileSync(join(ROOT, "ui", "chat.html"), "utf8");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(html);
      } catch (e) {
        res.writeHead(500); res.end(String(e));
      }
      return;
    }

    if (path === "/dsh-chat/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "connection": "keep-alive",
        "x-accel-buffering": "no",
      });
      res.write(`data: ${JSON.stringify({ kind: "session", sessionId })}\n\n`);
      clients.add(res);
      const ping = setInterval(() => { try { res.write(": ping\n\n"); } catch {} }, 15000);
      req.on("close", () => { clearInterval(ping); clients.delete(res); });
      return;
    }

    if (path === "/dsh-chat/send" && req.method === "POST") {
      try {
        const body = JSON.parse((await readBody(req)) || "{}");
        const text = String(body.text ?? "").trim();
        if (!text) { json(res, 400, { error: "empty" }); return; }
        const sid = await sendText(text);
        json(res, 200, { ok: true, sessionId: sid });
      } catch (e) {
        json(res, 500, { error: String(e?.message || e) });
      }
      return;
    }

    if (path === "/dsh-chat/new" && req.method === "POST") {
      sessionId = null;
      saveState({ sessionId: null });
      broadcast({ kind: "session", sessionId: null });
      json(res, 200, { ok: true });
      return;
    }

    if (path === "/dsh-chat/state") {
      json(res, 200, { sessionId });
      return;
    }

    res.writeHead(404); res.end();
  }

  ctx.effect(() => ctx.webServer.register({
    kind: "prefix",
    path: "/dsh-chat",
    auth: "anonymous",
    handler,
  }), "dsh-chat routes");

  // 拉起 Electron 小窗（等 webServer 就绪）
  let child = null;
  let attempts = 0;
  let timer = null;

  // 清掉上一次可能残留的小窗进程，免得单实例锁把新窗口挡掉
  try {
    const old = loadState().helperPid;
    if (old) { process.kill(old, "SIGTERM"); dbg("killed stale helper " + old); }
  } catch {}

  function electronPath() {
    const home = process.env.DSH_HOME || join(homedir(), ".dsh");
    return join(home, "electron", "Electron.app", "Contents", "MacOS", "Electron");
  }

  function launch() {
    if (child) return;
    let origin = null;
    try { origin = ctx.webServer.getOrigin(); } catch (e) { dbg("getOrigin err: " + e); }
    if (!origin) {
      if (attempts++ < 40) timer = setTimeout(launch, 500);
      return;
    }
    const env = {
      ...process.env,
      DSH_CHAT_URL: `${origin}/dsh-chat/?t=${token}`,
      DSH_CHAT_WINDOW_FILE: WINDOW_FILE,
      DSH_CHAT_DATA_DIR: DATA_DIR,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    try {
      child = spawn(electronPath(), [join(ROOT, "runtime", "electron-helper", "main.js")], {
        env,
        stdio: ["ignore", "inherit", "inherit"],
      });
      saveState({ helperPid: child?.pid });
      child.on("exit", (code) => { dbg("helper exit " + code); child = null; });
      child.on("error", (e) => { ctx.logger?.warn?.(`[dsh-chat] 启动小窗失败: ${e.message}`); child = null; });
    } catch (e) {
      ctx.logger?.warn?.(`[dsh-chat] ${e}`);
    }
  }

  timer = setTimeout(launch, 600);
  ctx.effect(() => () => {
    if (timer) clearTimeout(timer);
    try { child?.kill(); } catch {}
  }, "dsh-chat helper");
}
