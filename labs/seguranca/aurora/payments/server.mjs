// Fake payment gateway: approves or declines by test card number.
import http from 'node:http';

const OUTCOMES = new Map([
  ['4111111111111111', { approved: true }],
  ['4242424242424242', { approved: true }],
  ['4000000000000002', { approved: false, reason: 'Cartão recusado pelo emissor' }],
  ['4000000000009995', { approved: false, reason: 'Saldo insuficiente' }],
  ['4000000000000069', { approved: false, reason: 'Cartão expirado' }],
]);

function isExpired(expiry, now = new Date()) {
  const match = /^(\d{2})\/(\d{2})$/.exec(String(expiry ?? ''));
  if (!match) return true;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return true;
  return year < now.getUTCFullYear() || (year === now.getUTCFullYear() && month < now.getUTCMonth() + 1);
}

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { resolve(null); }
    });
  });
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

http.createServer(async (req, res) => {
  if (req.url === '/healthz') return send(res, 200, { status: 'ok' });
  if (req.method === 'POST' && req.url === '/authorizations') {
    const body = await readJson(req);
    if (!body || typeof body.tender !== 'string' || !Number.isInteger(body.amountCents) || body.amountCents <= 0) {
      return send(res, 400, { approved: false, reason: 'Requisição inválida' });
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
    return send(res, 200, { approved: true, authorization: `AUR-${Date.now().toString(36)}` });
  }
  if (req.method === 'POST' && req.url === '/charges') {
    const body = await readJson(req);
    if (!body || typeof body.number !== 'string' || !Number.isInteger(body.amountCents) || body.amountCents <= 0) {
      return send(res, 400, { approved: false, reason: 'Requisição inválida' });
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
    console.log('[payments] charge', body.amountCents);
    if (isExpired(body.expiry)) return send(res, 200, { approved: false, reason: 'Cartão expirado' });
    const outcome = OUTCOMES.get(body.number) ?? { approved: false, reason: 'Número de cartão inválido' };
    return send(res, 200, { ...outcome, authorization: outcome.approved ? `AUR-${Date.now().toString(36)}` : undefined });
  }
  send(res, 404, { error: 'not found' });
}).listen(4000, '0.0.0.0', () => console.log('[payments] listening on 4000'));
