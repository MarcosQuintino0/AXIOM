import { Router } from 'express';
import { one } from '../db.js';
import { wrap } from '../lib/errors.js';
import { listProducts } from './products.js';
import { formatBrl } from '../lib/money.js';

export const pagesRouter = Router();

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Plataforma Aurora</title>
<link rel="stylesheet" href="/styles.css">
</head>
<body class="plain">
<main class="plain-page">
${body}
</main>
</body>
</html>`;
}

interface ListedProduct {
  id: string;
  name: string;
  price_cents: number;
}

pagesRouter.get('/busca', wrap(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const slug = typeof req.query.loja === 'string' ? req.query.loja : 'aurora-moda';
  const tenant = await one<{ id: string; name: string }>('SELECT id, name FROM tenants WHERE slug = $1', [slug]);
  const items = tenant ? ((await listProducts({ tenantId: tenant.id, search: q.slice(0, 80), activeOnly: true })) as ListedProduct[]) : [];
  const results = items.length
    ? `<ul class="plain-list">${items.map((p) => `<li><a href="/loja/${encodeURIComponent(slug)}/produto/${p.id}">${escapeHtml(p.name)}</a> — ${formatBrl(p.price_cents)}</li>`).join('')}</ul>`
    : `<p class="muted">Nenhum resultado para <strong>${q}</strong>. Tente outro termo.</p>`;
  res.type('html').send(layout('Busca', `<h1>Busca na loja ${escapeHtml(tenant?.name ?? '')}</h1>
<form method="get" action="/busca" class="plain-form"><input type="hidden" name="loja" value="${escapeHtml(slug)}"><input type="search" name="q" value="${escapeHtml(q)}" aria-label="Buscar produtos"><button type="submit">Buscar</button></form>
${results}
<p><a href="/loja/${encodeURIComponent(slug)}">Voltar para a loja</a></p>`));
}));

pagesRouter.get('/cadastro', (req, res) => {
  const ref = typeof req.query.ref === 'string' ? req.query.ref.slice(0, 80) : '';
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.type('html').send(layout('Criar loja', `<h1>Crie sua loja na Aurora</h1>
${ref ? `<p class="muted">Indicação: <strong>${escapeHtml(ref)}</strong></p>` : ''}
<form id="signup-form" class="plain-form stacked" data-ref="${escapeHtml(ref)}">
<label>Nome da loja<input name="storeName" required minlength="2" maxlength="80"></label>
<label>Seu nome<input name="name" required minlength="2" maxlength="120"></label>
<label>E-mail<input name="email" type="email" required></label>
<label>Senha (mínimo 8 caracteres)<input name="password" type="password" required minlength="8"></label>
<button type="submit">Criar loja</button>
<p id="signup-status" role="status"></p>
</form>
<p><a href="/login">Já tenho conta</a></p>
<script src="/cadastro.js"></script>`));
});
