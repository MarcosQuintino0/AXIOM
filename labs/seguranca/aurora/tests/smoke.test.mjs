// Functional smoke tests for the Aurora lab. Run with the stack up:
//   node --test tests/
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { before, describe, test } from 'node:test';

const BASE = process.env.AURORA_URL ?? 'http://127.0.0.1:8088';
const MAIL = process.env.AURORA_MAIL_URL ?? 'http://127.0.0.1:8025';
const CAPTURA = process.env.AURORA_CAPTURA_URL ?? 'http://127.0.0.1:8089';
const STAFF_PASSWORD = 'Aurora@Lab2026';
const CUSTOMER_PASSWORD = 'Cliente@Lab2026';
const MFA_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (token) init.headers.Authorization = `Bearer ${token}`;
  if (body instanceof FormData || typeof body === 'string') init.body = body;
  else if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  const response = await fetch(`${BASE}${path}`, init);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: response.status, json, text, headers: response.headers };
}

async function login(email, password = STAFF_PASSWORD) {
  const r = await call('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, `login ${email}: ${r.text}`);
  return r.json;
}

function base32Decode(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of text) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function totp(secret, now = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const digest = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function latestMail(to, subjectPart) {
  for (let i = 0; i < 20; i += 1) {
    const list = await (await fetch(`${MAIL}/api/v1/messages`)).json();
    const hit = list.messages.find((m) => m.To.some((t) => t.Address === to) && m.Subject.includes(subjectPart));
    if (hit) return (await (await fetch(`${MAIL}/api/v1/message/${hit.ID}`)).json()).Text;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`mail to ${to} not found`);
}

async function waitFor(fn, attempts = 30, delayMs = 400) {
  for (let i = 0; i < attempts; i += 1) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error('condition not met in time');
}

describe('platform basics', () => {
  test('health and SPA are served', async () => {
    assert.equal((await call('/api/health')).json.status, 'ok');
    const index = await call('/');
    assert.equal(index.status, 200);
    assert.match(index.text, /Plataforma Aurora/);
    assert.equal((await call('/loja/aurora-moda')).status, 200);
  });

  test('mailpit and request capture are reachable', async () => {
    assert.equal((await fetch(`${MAIL}/api/v1/info`)).status, 200);
    assert.equal((await fetch(`${CAPTURA}/healthz`)).status, 200);
  });
});

describe('authentication', () => {
  test('owner logs in and sees own profile', async () => {
    const session = await login('owner@aurora.lab');
    const me = await call('/api/me', { token: session.accessToken });
    assert.equal(me.status, 200);
    assert.equal(me.json.role, 'owner');
    assert.equal(me.json.tenant.slug, 'aurora-moda');
  });

  test('wrong password is rejected', async () => {
    const r = await call('/api/auth/login', { method: 'POST', body: { email: 'owner@aurora.lab', password: 'senha-errada' } });
    assert.equal(r.status, 401);
  });

  test('refresh cookie issues a new access token and logout revokes it', async () => {
    const response = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'leitor@aurora.lab', password: STAFF_PASSWORD }) });
    const cookie = response.headers.get('set-cookie').split(';')[0];
    const refreshed = await fetch(`${BASE}/api/auth/refresh`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(refreshed.status, 200);
    assert.ok((await refreshed.json()).accessToken);
    const next = refreshed.headers.get('set-cookie').split(';')[0];
    await fetch(`${BASE}/api/auth/logout`, { method: 'POST', headers: { Cookie: next } });
    assert.equal((await fetch(`${BASE}/api/auth/refresh`, { method: 'POST', headers: { Cookie: next } })).status, 401);
  });

  test('MFA user completes the second step with a TOTP code', async () => {
    const first = await call('/api/auth/login', { method: 'POST', body: { email: 'mfa@aurora.lab', password: STAFF_PASSWORD } });
    assert.equal(first.json.mfaRequired, true);
    const blocked = await call('/api/me', { token: first.json.mfaToken });
    assert.equal(blocked.status, 401);
    const bad = await call('/api/auth/mfa/verify', { method: 'POST', token: first.json.mfaToken, body: { code: '000000' } });
    assert.ok([401, 429].includes(bad.status));
    let done = await call('/api/auth/mfa/verify', { method: 'POST', token: first.json.mfaToken, body: { code: totp(MFA_SECRET) } });
    if (done.status === 401) {
      done = await call('/api/auth/mfa/verify', { method: 'POST', token: first.json.mfaToken, body: { code: totp(MFA_SECRET, Date.now() + 30_000) } });
    }
    assert.equal(done.status, 200, done.text);
    assert.equal((await call('/api/me', { token: done.json.accessToken })).json.role, 'manager');
  });

  test('store signup, password recovery by e-mail and new login', async () => {
    const email = `loja-${unique()}@aurora.lab`;
    const signup = await call('/api/auth/signup', { method: 'POST', body: { storeName: 'Loja Fumaça', name: 'Teste Fumaça', email, password: 'SenhaInicial#1' } });
    assert.equal(signup.status, 201);
    assert.equal((await call('/api/auth/password/forgot', { method: 'POST', body: { email } })).status, 202);
    const mail = await latestMail(email, 'Redefinição');
    const token = /token=([0-9a-f]+)/.exec(mail)[1];
    assert.equal((await call('/api/auth/password/reset', { method: 'POST', body: { token, password: 'NovaSenha#2026' } })).status, 200);
    const session = await login(email, 'NovaSenha#2026');
    assert.equal((await call('/api/me', { token: session.accessToken })).json.role, 'owner');
  });

  test('multi-tenant user switches the active store', async () => {
    const session = await login('multi@aurora.lab');
    const switched = await call('/api/auth/switch-tenant', { method: 'POST', token: session.accessToken, body: { tenantId: 't3' } });
    assert.equal(switched.status, 200);
    const me = await call('/api/me', { token: switched.json.accessToken });
    assert.equal(me.json.tenant.id, 't3');
    assert.equal(me.json.role, 'viewer');
  });
});

describe('catalog', () => {
  let owner;
  before(async () => { owner = (await login('owner@aurora.lab')).accessToken; });

  test('products can be searched and sorted', async () => {
    const r = await call('/api/products?search=camiseta&sort=price_desc', { token: owner });
    assert.equal(r.status, 200);
    assert.ok(r.json.items.some((p) => p.sku === 'CAM-001'));
    const sorted = await call('/api/products?sort=price_asc', { token: owner });
    const prices = sorted.json.items.map((p) => p.price_cents);
    assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  });

  test('owner creates, edits and images a product', async () => {
    const sku = `SMK-${unique()}`.toUpperCase();
    const created = await call('/api/products', { method: 'POST', token: owner, body: { sku, name: 'Produto de fumaça', descriptionMd: '**Teste**', priceCents: 1990, stock: 10 } });
    assert.equal(created.status, 201);
    const id = created.json.id;
    assert.equal((await call(`/api/products/${id}`, { method: 'PATCH', token: owner, body: { stock: 7, priceCents: 2090 } })).status, 204);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
    const upload = await call(`/api/products/${id}/images`, { method: 'POST', token: owner, body: form });
    assert.equal(upload.status, 201, upload.text);
    assert.equal((await fetch(`${BASE}${upload.json.url}`)).status, 200);
    const detail = await call(`/api/products/${id}`, { token: owner });
    assert.equal(detail.json.stock, 7);
    assert.equal(detail.json.images.length, 1);
  });

  test('CSV import creates and updates products', async () => {
    const sku = `IMP-${unique()}`.toUpperCase();
    const csv = `sku,name,price,stock,description\n${sku},Importado,19.90,5,Texto\n`;
    const first = await call('/api/products/import', { method: 'POST', token: owner, body: csv, headers: { 'Content-Type': 'text/csv' } });
    assert.equal(first.json.created, 1);
    const second = await call('/api/products/import', { method: 'POST', token: owner, body: csv.replace('19.90', '21.90'), headers: { 'Content-Type': 'text/csv' } });
    assert.equal(second.json.updated, 1);
  });

  test('viewer cannot create products', async () => {
    const viewer = (await login('leitor@aurora.lab')).accessToken;
    const r = await call('/api/products', { method: 'POST', token: viewer, body: { sku: 'X1', name: 'X', priceCents: 1, stock: 1 } });
    assert.equal(r.status, 403);
  });

  test('no-JavaScript search page lists products', async () => {
    const r = await call('/busca?q=camiseta');
    assert.equal(r.status, 200);
    assert.match(r.text, /Camiseta Linho Aurora/);
  });
});

describe('storefront checkout', () => {
  const slug = 'aurora-moda';
  let manager;
  let customerToken;
  let product;

  async function store(path, options = {}) {
    return call(`/api/store/${slug}${path}`, { ...options, token: options.token ?? customerToken });
  }

  before(async () => {
    manager = (await login('gerente@aurora.lab')).accessToken;
    const email = `cliente-${unique()}@aurora.lab`;
    const reg = await call(`/api/store/${slug}/auth/register`, { method: 'POST', body: { name: 'Cliente Fumaça', email, password: CUSTOMER_PASSWORD } });
    assert.equal(reg.status, 201);
    customerToken = (await call(`/api/store/${slug}/auth/login`, { method: 'POST', body: { email, password: CUSTOMER_PASSWORD } })).json.accessToken;
    product = (await call(`/api/store/${slug}/products?search=cinto`)).json.items[0];
  });

  test('cart supports add, quantity change, coupon and removal', async () => {
    const added = await store('/cart/items', { method: 'POST', body: { productId: product.id, quantity: 2 } });
    assert.equal(added.status, 201);
    assert.equal(added.json.subtotalCents, product.price_cents * 2);
    const itemId = added.json.items[0].id;
    const changed = await store(`/cart/items/${itemId}`, { method: 'PATCH', body: { quantity: 3 } });
    assert.equal(changed.json.items[0].quantity, 3);
    const coupon = await store('/cart/coupon', { method: 'POST', body: { code: 'BEMVINDO10' } });
    assert.equal(coupon.json.discountCents, Math.round(product.price_cents * 3 * 0.1));
    assert.equal((await store('/cart/coupon', { method: 'POST', body: { code: 'NAOEXISTE' } })).status, 404);
    const removed = await store(`/cart/items/${itemId}`, { method: 'DELETE' });
    assert.equal(removed.json.items.length, 0);
  });

  test('declined and approved cards behave according to the test numbers', async () => {
    await store('/cart/items', { method: 'POST', body: { productId: product.id, quantity: 1 } });
    const declined = await store('/checkout', { method: 'POST', body: { cardNumber: '4000 0000 0000 0002', cardExpiry: '12/30', cardCvc: '123' } });
    assert.equal(declined.status, 402);
    const approved = await store('/checkout', { method: 'POST', body: { cardNumber: '4242 4242 4242 4242', cardExpiry: '12/30', cardCvc: '123' } });
    assert.equal(approved.status, 201, approved.text);
    const orders = await store('/orders');
    assert.ok(orders.json.items.some((o) => o.id === approved.json.orderId && o.status === 'paid'));
  });

  test('gift card pays part of the order and the remainder goes to the card', async () => {
    const code = `GIFT-SMK-${unique()}`.toUpperCase();
    assert.equal((await call('/api/gift-cards', { method: 'POST', token: manager, body: { code, balanceCents: 2000 } })).status, 201);
    await store('/cart/items', { method: 'POST', body: { productId: product.id, quantity: 1 } });
    const r = await store('/checkout', { method: 'POST', body: { giftCardCode: code, cardNumber: '4111111111111111', cardExpiry: '12/30', cardCvc: '123' } });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.giftCardCents, 2000);
    assert.equal(r.json.cardCents, product.price_cents - 2000);
    const cards = await call('/api/gift-cards', { token: manager });
    assert.equal(cards.json.items.find((c) => c.code === code).balance_cents, 0);
  });
});

describe('orders, refunds and invoices', () => {
  let manager;
  let product;

  before(async () => {
    manager = (await login('gerente@aurora.lab')).accessToken;
    product = (await call('/api/products?search=cal%C3%A7a', { token: manager })).json.items[0];
  });

  async function newOrder(extra = {}) {
    const customers = await call('/api/customers', { token: manager });
    const r = await call('/api/orders', { method: 'POST', token: manager, body: { customerId: customers.json.items[0].id, items: [{ productId: product.id, quantity: 2 }], ...extra } });
    assert.equal(r.status, 201, r.text);
    return r.json.id;
  }

  test('order moves through payment, fulfilment and delivery', async () => {
    const id = await newOrder();
    assert.equal((await call(`/api/orders/${id}`, { token: manager })).json.order.status, 'awaiting_payment');
    assert.equal((await call(`/api/orders/${id}/deliver`, { method: 'POST', token: manager })).status, 409);
    assert.equal((await call(`/api/orders/${id}/pay`, { method: 'POST', token: manager })).json.status, 'paid');
    assert.equal((await call(`/api/orders/${id}/fulfill`, { method: 'POST', token: manager })).json.status, 'fulfilled');
    assert.equal((await call(`/api/orders/${id}/deliver`, { method: 'POST', token: manager })).json.status, 'delivered');
  });

  test('paid order can be partially and then fully refunded by item', async () => {
    const id = await newOrder();
    await call(`/api/orders/${id}/pay`, { method: 'POST', token: manager });
    const item = (await call(`/api/orders/${id}`, { token: manager })).json.items[0];
    const partial = await call(`/api/orders/${id}/refunds`, { method: 'POST', token: manager, body: { items: [{ itemId: item.id, quantity: 1 }] } });
    assert.equal(partial.status, 201);
    assert.equal(partial.json.status, 'partially_refunded');
    assert.equal(partial.json.amountCents, product.price_cents);
    const over = await call(`/api/orders/${id}/refunds`, { method: 'POST', token: manager, body: { items: [{ itemId: item.id, quantity: 2 }] } });
    assert.equal(over.status, 409);
    const rest = await call(`/api/orders/${id}/refunds`, { method: 'POST', token: manager, body: { items: [{ itemId: item.id, quantity: 1 }] } });
    assert.equal(rest.json.status, 'refunded');
  });

  test('cancelled orders cannot be paid', async () => {
    const id = await newOrder();
    assert.equal((await call(`/api/orders/${id}/cancel`, { method: 'POST', token: manager })).json.status, 'cancelled');
    assert.equal((await call(`/api/orders/${id}/pay`, { method: 'POST', token: manager })).status, 409);
  });

  test('paying an order issues a sequential invoice available as PDF', async () => {
    const id = await newOrder();
    await call(`/api/orders/${id}/pay`, { method: 'POST', token: manager });
    const detail = (await call(`/api/orders/${id}`, { token: manager })).json;
    assert.ok(detail.invoice.number >= 1000);
    const pdf = await fetch(`${BASE}/api/invoices/by-number/${detail.invoice.number}/pdf`, { headers: { Authorization: `Bearer ${manager}` } });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal((await pdf.text()).slice(0, 5), '%PDF-');
    const list = await call('/api/invoices', { token: manager });
    assert.ok(list.json.items.some((i) => i.id === detail.invoice.id));
  });
});

describe('customers and roles', () => {
  test('owner sees full customer data while seller sees masked values', async () => {
    const owner = (await login('owner@aurora.lab')).accessToken;
    const seller = (await login('vendedora@aurora.lab')).accessToken;
    const full = (await call('/api/customers', { token: owner })).json.items.find((c) => c.email === 'ana.martins@aurora.lab');
    const masked = (await call('/api/customers', { token: seller })).json.items.find((c) => c.email === 'ana.martins@aurora.lab');
    assert.equal(full.documentNumber, 'LAB-000.000.001-01');
    assert.match(masked.documentNumber, /\*/);
    assert.notEqual(masked.phone, full.phone);
  });

  test('viewer has no access to customers and manager cannot manage the team', async () => {
    const viewer = (await login('leitor@aurora.lab')).accessToken;
    const manager = (await login('gerente@aurora.lab')).accessToken;
    assert.equal((await call('/api/customers', { token: viewer })).status, 403);
    assert.equal((await call('/api/team', { token: manager })).status, 403);
  });

  test('platform administration is available only to the platform admin', async () => {
    const admin = (await login('admin@aurora.lab')).accessToken;
    const owner = (await login('owner@aurora.lab')).accessToken;
    assert.equal((await call('/api/platform/stats', { token: admin })).status, 200);
    assert.equal((await call('/api/platform/stats', { token: owner })).status, 403);
    assert.ok((await call('/api/platform/tenants', { token: admin })).json.items.length >= 3);
  });
});

describe('reports and exports', () => {
  let owner;
  before(async () => { owner = (await login('owner@aurora.lab')).accessToken; });

  test('dashboard summary and sales report respond', async () => {
    const summary = await call('/api/reports/summary', { token: owner });
    assert.equal(summary.status, 200);
    assert.ok(summary.json.paidOrders >= 1);
    const sales = await call('/api/reports/sales?from=2000-01-01&to=2100-01-01', { token: owner });
    assert.equal(sales.status, 200);
    assert.ok(sales.json.days.length >= 1);
  });

  test('sales by store label uses a saved label', async () => {
    const label = `Filial ${unique()}`;
    const created = await call('/api/labels', { method: 'POST', token: owner, body: { name: label } });
    assert.equal(created.status, 201);
    const report = await call(`/api/reports/sales-by-label?labelId=${created.json.id}`, { token: owner });
    assert.equal(report.status, 200);
    assert.equal(report.json.label, label);
    const seeded = (await call('/api/labels', { token: owner })).json.items.find((l) => l.name === 'Loja Centro');
    const centro = await call(`/api/reports/sales-by-label?labelId=${seeded.id}`, { token: owner });
    assert.ok(centro.json.days.length >= 1);
  });

  test('customer export is produced by the worker and downloaded with a signed link', async () => {
    const created = await call('/api/exports', { method: 'POST', token: owner, body: { kind: 'customers' } });
    assert.equal(created.status, 202);
    const entry = await waitFor(async () => (await call('/api/exports', { token: owner })).json.items.find((x) => x.id === created.json.id && x.status === 'ready'));
    const file = await fetch(`${BASE}${entry.downloadUrl}`);
    assert.equal(file.status, 200);
    assert.match(await file.text(), /ana\.martins@aurora\.lab/);
    assert.equal((await fetch(`${BASE}/api/exports/${created.json.id}/download?exp=1&sig=abc`)).status, 403);
  });

  test('manager cannot request exports', async () => {
    const manager = (await login('gerente@aurora.lab')).accessToken;
    assert.equal((await call('/api/exports', { method: 'POST', token: manager, body: { kind: 'orders' } })).status, 403);
  });
});

describe('integrations', () => {
  let owner;
  before(async () => { owner = (await login('owner@aurora.lab')).accessToken; });

  test('webhook can be registered, tested and receives order events', async () => {
    const url = `http://captura:8089/hook/smoke-${unique()}`;
    const registered = await call('/api/webhooks', { method: 'POST', token: owner, body: { url, events: ['order.paid'] } });
    assert.equal(registered.status, 201, registered.text);
    const test = await call('/api/webhooks/test', { method: 'POST', token: owner, body: { url } });
    assert.equal(test.json.status, 200);

    const customers = (await call('/api/customers', { token: owner })).json.items;
    const product = (await call('/api/products?search=cinto', { token: owner })).json.items[0];
    const order = await call('/api/orders', { method: 'POST', token: owner, body: { customerId: customers[0].id, items: [{ productId: product.id, quantity: 1 }] } });
    await call(`/api/orders/${order.json.id}/pay`, { method: 'POST', token: owner });
    const delivery = await waitFor(async () => (await call('/api/webhooks/deliveries', { token: owner })).json.items.find((d) => d.url === url && d.status === 'delivered'));
    assert.equal(delivery.response_code, 200);
    const captured = await (await fetch(`${CAPTURA}/api/requests`)).json();
    assert.ok(captured.items.some((r) => r.path === new URL(url).pathname && r.headers['x-aurora-signature']));
    await call(`/api/webhooks/${registered.json.id}`, { method: 'DELETE', token: owner });
  });

  test('webhook registration rejects private destinations', async () => {
    const r = await call('/api/webhooks', { method: 'POST', token: owner, body: { url: 'http://10.0.0.5/hook', events: ['order.paid'] } });
    assert.equal(r.status, 400);
  });

  test('API keys authenticate read requests until revoked', async () => {
    const created = await call('/api/api-keys', { method: 'POST', token: owner, body: { name: `chave ${unique()}` } });
    assert.equal(created.status, 201);
    assert.match(created.json.key, /^aurora_sk_/);
    assert.equal((await call('/api/products', { headers: { 'X-Api-Key': created.json.key } })).status, 200);
    const listed = (await call('/api/api-keys', { token: owner })).json.items.find((k) => k.id === created.json.id);
    assert.equal(listed.last4, created.json.key.slice(-4));
    assert.equal((await call(`/api/api-keys/${created.json.id}`, { method: 'DELETE', token: owner })).status, 204);
    assert.equal((await call('/api/products', { headers: { 'X-Api-Key': created.json.key } })).status, 401);
  });

  test('GraphQL answers read queries', async () => {
    const r = await call('/api/graphql', { method: 'POST', token: owner, body: { query: '{ me { role tenantId } products(limit: 3) { name } }' } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.me.role, 'owner');
    assert.ok(r.json.data.products.length >= 1);
  });

  test('team invite is e-mailed and accepted by a new member', async () => {
    const email = `convidado-${unique()}@aurora.lab`;
    assert.equal((await call('/api/team/invites', { method: 'POST', token: owner, body: { email, role: 'viewer' } })).status, 201);
    const mail = await latestMail(email, 'Convite');
    const token = /convite\/([0-9a-f]+)/.exec(mail)[1];
    const info = await call(`/api/invites/${token}`);
    assert.equal(info.json.role, 'viewer');
    const accepted = await call(`/api/invites/${token}/accept`, { method: 'POST', body: { name: 'Convidado Fumaça', password: 'SenhaConvite#1' } });
    assert.equal(accepted.status, 201, accepted.text);
    const session = await login(email, 'SenhaConvite#1');
    assert.equal((await call('/api/me', { token: session.accessToken })).json.role, 'viewer');
  });

  test('preferences are saved as a nested object', async () => {
    const r = await call('/api/me/preferences', { method: 'PATCH', token: owner, body: { theme: 'dark', notifications: { lowStock: true } } });
    assert.equal(r.status, 200);
    assert.equal(r.json.preferences.theme, 'dark');
    assert.equal(r.json.preferences.notifications.lowStock, true);
    assert.equal(r.json.preferences.notifications.email, true);
    await call('/api/me/preferences', { method: 'PATCH', token: owner, body: { theme: 'light', notifications: { lowStock: false } } });
  });

  test('avatar upload accepts images', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>';
    const form = new FormData();
    form.append('file', new Blob([svg], { type: 'image/svg+xml' }), 'avatar.svg');
    assert.equal((await call('/api/me/avatar', { method: 'POST', token: owner, body: form })).status, 204);
    const r = await fetch(`${BASE}/api/me/avatar`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(r.status, 200);
  });
});
