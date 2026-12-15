export const PUBLISHABLE_KEY = 'aurora_pk_test_51Lq0aGv7mXr2NcT8dWk4yHs9';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else if (key === 'value') el.value = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export const money = (cents) => {
  const value = Number(cents) / 100;
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

export const dateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');
export const dateOnly = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');

export const STATUS_LABELS = {
  awaiting_payment: 'Aguardando pagamento', paid: 'Pago', fulfilled: 'Despachado', delivered: 'Entregue',
  cancelled: 'Cancelado', refunded: 'Reembolsado', partially_refunded: 'Reembolso parcial',
  queued: 'Na fila', running: 'Processando', ready: 'Pronto', failed: 'Falhou', pending: 'Pendente', delivered_ok: 'Entregue',
  skipped: 'Ignorado',
};

export const statusBadge = (status) => h('span', { class: `badge ${status}` }, STATUS_LABELS[status] ?? status);

export const ROLE_LABELS = { owner: 'Proprietário', manager: 'Gerente', seller: 'Vendedor', viewer: 'Leitura' };

export function renderMarkdown(source) {
  const root = h('div', { class: 'markdown' });
  const inline = (text) => {
    const out = [];
    const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      out.push(text.slice(last, match.index));
      const token = match[0];
      if (token.startsWith('**')) out.push(h('strong', {}, token.slice(2, -2)));
      else if (token.startsWith('*')) out.push(h('em', {}, token.slice(1, -1)));
      else {
        const [, label, url] = /\[([^\]]+)\]\(([^)]+)\)/.exec(token);
        out.push(h('a', { href: url, rel: 'noopener noreferrer', target: '_blank' }, label));
      }
      last = match.index + token.length;
    }
    out.push(text.slice(last));
    return out;
  };
  let list = null;
  for (const line of String(source ?? '').split(/\r?\n/)) {
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item) {
      if (!list) { list = h('ul'); root.append(list); }
      list.append(h('li', {}, inline(item[1])));
      continue;
    }
    list = null;
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) root.append(h(`h${heading[1].length + 2}`, {}, inline(heading[2])));
    else if (line.trim()) root.append(h('p', {}, inline(line)));
  }
  return root;
}

export const session = {
  get token() { return sessionStorage.getItem('aurora_token'); },
  set token(value) {
    if (value) { sessionStorage.setItem('aurora_token', value); localStorage.setItem('aurora_session', '1'); } else sessionStorage.removeItem('aurora_token');
  },
  get hint() { return localStorage.getItem('aurora_session') === '1'; },
  clear() { sessionStorage.removeItem('aurora_token'); localStorage.removeItem('aurora_session'); },
};

export class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

let refreshing = null;

async function refreshSession() {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then(async (r) => { if (!r.ok) return false; session.token = (await r.json()).accessToken; return true; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function api(path, { method = 'GET', body, token, raw = false, headers = {}, retry = true } = {}) {
  const auth = token === undefined ? session.token : token;
  const init = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (auth) init.headers.Authorization = `Bearer ${auth}`;
  if (body instanceof FormData) init.body = body;
  else if (typeof body === 'string') init.body = body;
  else if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  const response = await fetch(`/api${path}`, init);
  if (response.status === 401 && retry && token === undefined && session.token && !path.startsWith('/auth/')) {
    if (await refreshSession()) return api(path, { method, body, raw, headers, retry: false });
  }
  if (raw) return response;
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Erro inesperado', data.code);
  return data;
}

export { refreshSession };

export function flash(container, message, isError = false) {
  container.prepend(h('div', { class: `flash${isError ? ' error' : ''}`, role: isError ? 'alert' : 'status' }, message));
  setTimeout(() => container.querySelector('.flash')?.remove(), 6000);
}

export function table(headers, rows) {
  return h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, headers.map((t) => h('th', {}, t)))), h('tbody', {}, rows)));
}

export function imageNode(url, mime, alt, { vector = false } = {}) {
  if (vector && (mime === 'image/svg+xml' || String(url).endsWith('.svg'))) {
    return h('object', { data: url, type: 'image/svg+xml', 'aria-label': alt });
  }
  return h('img', { src: url, alt, class: 'thumb' });
}
