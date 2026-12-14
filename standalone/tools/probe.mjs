import WebSocket from "/Users/sky/.dsh/profiles/desktop/node_modules/ws/index.js";
import crypto from "node:crypto";
import fs from "node:fs";

const TOKEN_FILE = new URL("./.token", import.meta.url).pathname;
const URL_WS = process.env.DSH_WS_URL || "ws://127.0.0.1:3081/ws/mobile";
const PAIR_CODE = process.env.DSH_PAIR_CODE || "";
const DEVICE_ID = fs.existsSync(TOKEN_FILE + ".dev")
  ? fs.readFileSync(TOKEN_FILE + ".dev", "utf8").trim()
  : crypto.randomUUID();

const text = process.argv.slice(2).join(" ") || "ping from CLI";

function connect(headers) {
  const protos = ["dsh-mobile-v1"];
  if (headers.sub) protos.push(headers.sub);
  return new WebSocket(URL_WS, protos, {
    headers: { "X-DSH-Device-ID": DEVICE_ID, ...(headers.auth ? { Authorization: `Bearer ${headers.auth}` } : {}) },
  });
}

function run(ws, label) {
  let sessionId = null;
  const done = new Promise((resolve) => {
    const timer = setTimeout(() => { console.log(`[${label}] 超时退出`); ws.close(); resolve(); }, 25000);
    ws.on("message", (buf) => {
      let m; try { m = JSON.parse(buf.toString()); } catch { return; }
      const t = m.type || m.kind;
      if (t === "paired") {
        fs.writeFileSync(TOKEN_FILE, m.token);
        fs.writeFileSync(TOKEN_FILE + ".dev", DEVICE_ID);
        console.log("[paired] token 已保存");
        return;
      }
      if (t === "hello") {
        console.log("[hello]", m.authenticated, "protocol", m.protocol);
        ws.send(JSON.stringify({ type: "message", text }));
        return;
      }
      if (t === "sent") { sessionId = m.sessionId || sessionId; console.log("[sent] session:", sessionId); return; }
      if (t === "error") { console.log("[error]", JSON.stringify(m).slice(0, 300)); return; }
      const s = JSON.stringify(m);
      if (s.length > 0 && /assistant|delta|text|content/i.test(s)) {
        console.log("[" + t + "]", s.slice(0, 400));
      }
    });
    ws.on("close", (c) => { console.log(`[${label}] 关闭`, c); clearTimeout(timer); resolve(); });
    ws.on("error", (e) => { console.log(`[${label}] 错误`, e.message); });
  });
  return done;
}

const saved = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, "utf8").trim() : null;
if (saved) {
  console.log("用已保存的 token 连接…");
  await run(connect({ auth: saved }), "auth");
} else {
  console.log("首次配对…");
  await run(connect({ sub: `dsh-pair.${PAIR_CODE}` }), "pair");
}
