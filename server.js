/**
 * SDH Dev Server — Cloud Edition
 * Deployable to Railway, Render, Fly.io etc.
 *
 * Changes from local version:
 *  - Binds to 0.0.0.0 (not 127.0.0.1)
 *  - PORT from environment variable (Railway/Render inject this)
 *  - Optional AUTH_TOKEN env var — if set, all requests must include
 *    ?token=xxx (WS) or Authorization: Bearer xxx (HTTP)
 *  - Skips manifest.json check (no extension dir on cloud)
 *  - Serves a minimal status page at GET /
 */

const http    = require('http');
const fs      = require('fs');
const path    = require('path');
const { WebSocketServer } = require('ws');

const PORT       = parseInt(process.env.PORT || '7821', 10);
const AUTH_TOKEN = process.env.AUTH_TOKEN || '';
const extDir     = process.env.EXT_DIR || '';

console.log(`\n⚡ SDH Dev Server (Cloud)`);
console.log(`   Port      : ${PORT}`);
console.log(`   Auth      : ${AUTH_TOKEN ? 'enabled' : 'disabled (set AUTH_TOKEN to secure)'}`);
console.log(`   Ext dir   : ${extDir || '(none — cloud mode)'}\n`);

function isAuthorized(req) {
  if (!AUTH_TOKEN) return true;
  const authHeader = req.headers['authorization'] || '';
  if (authHeader === `Bearer ${AUTH_TOKEN}`) return true;
  const url = new URL(req.url, `http://localhost`);
  if (url.searchParams.get('token') === AUTH_TOKEN) return true;
  return false;
}

const MAX_LOGS = 500;
const logs = [];
let logSeq = 0;

function addLog(entry) {
  entry.seq = ++logSeq;
  entry.ts  = entry.ts || Date.now();
  logs.push(entry);
  if (logs.length > MAX_LOGS) logs.shift();
  broadcast({ type: 'log', entry });
}

const clients = new Set();

function broadcast(msg) {
  const str = JSON.stringify(msg);
  clients.forEach(ws => { try { ws.send(str); } catch(e) {} });
}

const httpServer = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url, `http://localhost`);

  // Status page — no auth required
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!DOCTYPE html><html><head><title>SDH Dev Server</title>
<style>body{font-family:monospace;background:#0f0f0f;color:#e2e2e2;padding:2rem}h1{color:#10b981}.dim{color:#666}</style>
</head><body>
<h1>⚡ SDH Dev Server</h1>
<p>Status: <strong style="color:#10b981">running</strong></p>
<p class="dim">Logs buffered: ${logs.length} / ${MAX_LOGS}</p>
<p class="dim">WS clients connected: ${clients.size}</p>
<p class="dim">Auth: ${AUTH_TOKEN ? 'enabled' : 'disabled'}</p>
<hr style="border-color:#333">
<p class="dim">Connect your devpanel to:<br><strong>wss://${req.headers.host}${AUTH_TOKEN ? '?token=YOUR_TOKEN' : ''}</strong></p>
</body></html>`);
    return;
  }

  if (!isAuthorized(req)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized. Pass Authorization: Bearer TOKEN or ?token=TOKEN' }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, logCount: logs.length, clients: clients.size, port: PORT }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/logs') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ logs, count: logs.length }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/files') {
    if (!extDir) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'No EXT_DIR set — extension reads files from its own bundle in cloud mode.' }));
      return;
    }
    const targets = ['injected.js', 'content-script.js', 'background.js', 'content-styles.css'];
    const files = {};
    targets.forEach(f => {
      const fp = path.join(extDir, f);
      if (fs.existsSync(fp)) files[f] = fs.readFileSync(fp, 'utf8');
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ files, extDir }));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/apply') {
    if (!extDir) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Cloud mode: no EXT_DIR set. Apply fixes manually from the Code Fix tab.' }));
      return;
    }
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const allowed = ['injected.js','content-script.js','background.js','content-styles.css','popup.js','popup.css'];
        const results = [];
        for (const [filename, content] of Object.entries(payload.files || {})) {
          const safe = path.basename(filename);
          if (!allowed.includes(safe)) { results.push({ file: safe, status: 'rejected' }); continue; }
          const dest = path.join(extDir, safe);
          if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + '.bak');
          fs.writeFileSync(dest, content, 'utf8');
          results.push({ file: safe, status: 'written' });
          addLog({ type: 'apply', file: safe, message: `✓ ${safe} updated` });
        }
        broadcast({ type: 'reload' });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, results }));
      } catch(e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/log') {
    let body = '';
    req.on('data', d => body += d);
    req.on('end', () => {
      try { addLog(JSON.parse(body)); res.writeHead(200); res.end('ok'); }
      catch(e) { res.writeHead(400); res.end('bad json'); }
    });
    return;
  }

  res.writeHead(404); res.end('not found');
});

const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws, req) => {
  if (AUTH_TOKEN) {
    const url = new URL(req.url, 'http://localhost');
    if (url.searchParams.get('token') !== AUTH_TOKEN) {
      ws.close(1008, 'Unauthorized');
      return;
    }
  }
  clients.add(ws);
  console.log(`WS client connected (total: ${clients.size})`);
  ws.send(JSON.stringify({ type: 'init', logs: logs.slice(-100) }));
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'log') addLog(msg.entry);
    } catch(e) {}
  });
  ws.on('close', () => {
    clients.delete(ws);
    console.log(`WS client disconnected (total: ${clients.size})`);
  });
});

// Bind to 0.0.0.0 for cloud hosting
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`✓ Listening on 0.0.0.0:${PORT}`);
});
