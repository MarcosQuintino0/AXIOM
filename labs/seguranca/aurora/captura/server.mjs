// Request inspection service: records every request sent to /hook/* so deliveries can be inspected.
import http from 'node:http';

const MAX_ENTRIES = 100;
const entries = [];
let counter = 0;

const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= 64 * 1024) chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

function page() {
  const rows = entries.map((e) => `<article><h3>#${e.id} ${escapeHtml(e.method)} ${escapeHtml(e.path)}</h3><small>${escapeHtml(e.at)}</small><pre>${escapeHtml(JSON.stringify(e.headers, null, 2))}</pre><pre>${escapeHtml(e.body)}</pre></article>`).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Captura de requisições</title>
<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem}article{border:1px solid #ddd;border-radius:8px;padding:.5rem 1rem;margin:1rem 0}pre{background:#f6f6f6;padding:.5rem;overflow:auto}</style></head>
<body><h1>Captura de requisições</h1><p>Envie requisições para <code>/hook/qualquer-nome</code>. Últimas ${MAX_ENTRIES} ficam listadas.</p>${rows || '<p>Nenhuma requisição recebida.</p>'}</body></html>`;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://captura');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (url.pathname === '/redirect-to') {
    const target = url.searchParams.get('url');
    if (!target) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      return res.end('missing url');
    }
    res.writeHead(302, { Location: target });
    return res.end();
  }
  if (url.pathname === '/api/requests') {
    if (req.method === 'DELETE') {
      entries.length = 0;
      res.writeHead(204);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ items: entries }));
  }
  if (url.pathname.startsWith('/hook/')) {
    const body = await readBody(req);
    counter += 1;
    entries.unshift({ id: counter, at: new Date().toISOString(), method: req.method, path: url.pathname + url.search, headers: req.headers, body });
    entries.length = Math.min(entries.length, MAX_ENTRIES);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ received: counter }));
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page());
}).listen(8089, '0.0.0.0', () => console.log('[captura] listening on 8089'));
