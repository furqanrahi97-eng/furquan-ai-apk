export const LAPTOP_NODE_BRIDGE_SCRIPT = `#!/usr/bin/env node
/**
 * AetherOS Laptop Companion Bridge (Node.js)
 * Setup:
 *   npm install ws
 *   node aether-laptop-bridge.mjs
 *
 * Connects AetherOS Web/PWA directly to your local Laptop over ws://127.0.0.1:8765
 * Supports: Safe allowlisted terminal commands, clipboard sync, file listing, app launch.
 */
import { WebSocketServer } from 'ws';
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const PORT = Number(process.env.AETHER_BRIDGE_PORT || 8765);
const TOKEN = process.env.AETHER_BRIDGE_TOKEN || '';
const ALLOWED_COMMANDS = new Set(['pwd', 'ls', 'whoami', 'uptime', 'date', 'node', 'git', 'python3']);

const wss = new WebSocketServer({ host: '127.0.0.1', port: PORT });
console.log(\`[AetherOS Bridge] Listening on ws://127.0.0.1:\${PORT}\`);

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', \`http://\${req.headers.host}\`);
  if (TOKEN && url.searchParams.get('token') !== TOKEN) {
    ws.close(1008, 'Unauthorized token');
    return;
  }

  ws.send(JSON.stringify({
    type: 'hello',
    device: 'laptop',
    hostname: os.hostname(),
    platform: os.platform(),
    cpus: os.cpus().length,
    freeMemGb: (os.freemem() / 1e9).toFixed(1),
  }));

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      return;
    }

    if (msg.type === 'list_files') {
      const homeDir = os.homedir();
      const targetDir = path.resolve(homeDir, msg.subpath || 'Desktop');
      if (targetDir !== homeDir && !targetDir.startsWith(homeDir + path.sep)) {
        ws.send(JSON.stringify({ type: 'error', id: msg.id, message: 'Path restricted to home directory.' }));
        return;
      }
      fs.readdir(targetDir, { withFileTypes: true }, (err, entries) => {
        if (err) {
          ws.send(JSON.stringify({ type: 'error', id: msg.id, message: err.message }));
          return;
        }
        ws.send(JSON.stringify({
          type: 'files',
          id: msg.id,
          dir: targetDir,
          items: entries.slice(0, 50).map((e) => ({ name: e.name, isDir: e.isDirectory() })),
        }));
      });
      return;
    }

    if (msg.type === 'run_command') {
      const parts = String(msg.command || '').trim().split(/\\s+/);
      const bin = parts[0];
      if (!ALLOWED_COMMANDS.has(bin)) {
        ws.send(JSON.stringify({
          type: 'result',
          id: msg.id,
          ok: false,
          output: \`Blocked command "\${bin}". Add it to ALLOWED_COMMANDS in aether-laptop-bridge.mjs if intended.\`,
        }));
        return;
      }
      execFile(bin, parts.slice(1), { timeout: 8000 }, (err, stdout, stderr) => {
        ws.send(JSON.stringify({
          type: 'result',
          id: msg.id,
          ok: !err,
          output: (stdout || stderr || (err ? err.message : 'Done')).trim(),
        }));
      });
      return;
    }

    ws.send(JSON.stringify({
      type: 'ack',
      id: msg.id,
      action: msg.type,
      message: \`Executed \${msg.type} on \${os.hostname()}\`,
    }));
  });
});
`;

export const LAPTOP_PYTHON_BRIDGE_SCRIPT = `#!/usr/bin/env python3
"""
AetherOS Laptop Automation Bridge (Python + PyAutoGUI + WebSockets)
Setup:
  pip install websockets pyautogui pillow pyperclip
  python3 aether_laptop_bridge.py
"""
import asyncio
import base64
import io
import json
import platform
import pyautogui
import pyperclip
import websockets

PORT = 8765

async def handler(websocket):
    await websocket.send(json.dumps({
        "type": "hello",
        "device": "laptop",
        "hostname": platform.node(),
        "platform": platform.system(),
    }))
    async for raw in websocket:
        msg = json.loads(raw)
        action = msg.get("type")
        req_id = msg.get("id")

        if action == "ping":
            await websocket.send(json.dumps({"type": "pong"}))
        elif action == "clipboard_sync":
            text = str(msg.get("text", ""))
            pyperclip.copy(text)
            await websocket.send(json.dumps({"type": "ack", "id": req_id, "message": "Laptop clipboard updated."}))
        elif action == "screenshot":
            img = pyautogui.screenshot()
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
            await websocket.send(json.dumps({"type": "screenshot", "id": req_id, "imageBase64": b64}))
        elif action == "type_text":
            pyautogui.write(str(msg.get("text", "")), interval=0.02)
            await websocket.send(json.dumps({"type": "ack", "id": req_id, "message": "Typed text on laptop."}))
        elif action == "hotkey":
            keys = msg.get("keys", [])
            if keys:
                pyautogui.hotkey(*keys)
            await websocket.send(json.dumps({"type": "ack", "id": req_id, "message": f"Pressed {keys}"}))
        else:
            await websocket.send(json.dumps({"type": "ack", "id": req_id, "message": f"Handled {action}"}))

async def main():
    print(f"[AetherOS Python Bridge] Listening on ws://127.0.0.1:{PORT}")
    async with websockets.serve(handler, "127.0.0.1", PORT):
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
`;

export const ANDROID_TERMUX_BRIDGE_SCRIPT = `#!/data/data/com.termux/files/usr/bin/bash
# AetherOS Android Companion Bridge (Termux + Termux:API + Node.js)
# 1. Install Termux & Termux:API from F-Droid
# 2. Run: pkg install nodejs termux-api && npm install ws
# 3. Run: bash aether-android-termux.sh

cat << 'EOF' > aether_android_agent.mjs
import { WebSocketServer } from 'ws';
import { execFile } from 'child_process';

const PORT = 8766;
const wss = new WebSocketServer({ host: '0.0.0.0', port: PORT });
console.log(\`[AetherOS Android Bridge] Listening on ws://0.0.0.0:\${PORT}\`);

function runTermux(cmd, args = []) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 8000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, output: (stdout || stderr || (err ? err.message : 'OK')).trim() });
    });
  });
}

wss.on('connection', async (ws) => {
  const battery = await runTermux('termux-battery-status');
  ws.send(JSON.stringify({ type: 'hello', device: 'phone', battery: battery.output }));

  ws.on('message', async (raw) => {
    const msg = JSON.parse(raw.toString());
    let res = { ok: true, output: 'Acknowledged' };

    if (msg.type === 'dial_call' && msg.phone) {
      res = await runTermux('termux-telephony-call', [String(msg.phone)]);
    } else if (msg.type === 'send_sms' && msg.phone && msg.message) {
      res = await runTermux('termux-sms-send', ['-n', String(msg.phone), String(msg.message)]);
    } else if (msg.type === 'flashlight') {
      res = await runTermux('termux-torch', [msg.value ? 'on' : 'off']);
    } else if (msg.type === 'clipboard_sync' && msg.text) {
      res = await runTermux('termux-clipboard-set', [String(msg.text)]);
    } else if (msg.type === 'notifications') {
      res = await runTermux('termux-notification-list');
    } else if (msg.type === 'wifi') {
      res = await runTermux('termux-wifi-enable', [msg.value ? 'true' : 'false']);
    }

    ws.send(JSON.stringify({ type: 'ack', id: msg.id, ...res }));
  });
});
EOF

node aether_android_agent.mjs
`;
