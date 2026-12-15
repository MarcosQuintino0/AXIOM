import { ApiError, clear, flash, h, money, PUBLISHABLE_KEY, renderMarkdown, statusBadge, dateOnly, table } from './lib.js';
import { link } from './main.js';

function tokenKey(slug) { return `aurora_customer_${slug}`; }

async function storeApi(slug, path, { method = 'GET', body, auth = false } = {}) {
  const headers = { 'X-Aurora-Publishable-Key': PUBLISHABLE_KEY };
  if (auth) {
    const token = sessionStorage.getItem(tokenKey(slug));
    if (!token) throw new ApiError(401, 'Entre na sua conta para continuar');
    headers.Authorization = `Bearer ${token}`;
  }
  const init = { method, headers };
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  const response = await fetch(`/api/store/${encodeURIComponent(slug)}${path}`, init);
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data?.error ?? 'Erro inesperado', data?.code);
  return data;
}

const field = (label, input) => h('label', {}, label, input);

export async function renderStore(path) {
  const parts = path.split('/').filter(Boolean); // loja, slug, ...
  const slug = parts[1];
  const view = h('main', { class: 'store-main' });
  let info;
  try { info = await storeApi(slug, ''); } catch {
    return h('main', { class: 'auth-page' }, h('div', { class: 'card' }, h('h1', {}, 'Loja não encontrada')));
  }
  const loggedIn = Boolean(sessionStorage.getItem(tokenKey(slug)));
  const base = `/loja/${slug}`;
  const header = h('header', { class: 'store-header' },
    link(base, info.name, { class: 'brand' }),
    h('form', { onsubmit: (e) => { e.preventDefault(); history.pushState({}, '', `${base}?q=${encodeURIComponent(e.target.q.value)}`); window.dispatchEvent(new PopStateEvent('popstate')); } },
      h('input', { type: 'search', name: 'q', placeholder: 'Buscar produtos', 'aria-label': 'Buscar produtos' }), ' ', h('button', { type: 'submit', class: 'secondary' }, 'Buscar')),
    h('span', { class: 'spacer' }),
    link(`${base}/carrinho`, 'Carrinho'),
    loggedIn ? link(`${base}/pedidos`, 'Meus pedidos') : link(`${base}/entrar`, 'Entrar'),
    loggedIn ? h('button', { class: 'secondary', onclick: () => { sessionStorage.removeItem(tokenKey(slug)); location.assign(base); } }, 'Sair') : null);

  const rest = parts.slice(2);
  try {
    if (rest.length === 0) await catalog(view, slug, base);
    else if (rest[0] === 'produto') await productPage(view, slug, base, rest[1]);
    else if (rest[0] === 'carrinho') await cartPage(view, slug, base);
    else if (rest[0] === 'entrar') await authPage(view, slug, base);
    else if (rest[0] === 'pedidos') await ordersPage(view, slug);
    else view.append(h('h1', {}, 'Página não encontrada'));
  } catch (error) {
    if (error.status === 401 && rest[0] !== 'entrar') { view.append(h('p', {}, 'Entre na sua conta para continuar. ', link(`${base}/entrar`, 'Entrar'))); } else flash(view, error.message, true);
  }
  return h('div', {}, header, view);
}

async function catalog(view, slug, base) {
  const q = new URLSearchParams(location.search).get('q') ?? '';
  const data = await storeApi(slug, `/products?search=${encodeURIComponent(q)}`);
  view.append(h('h1', {}, q ? `Resultados para "${q}"` : 'Produtos'));
  if (!data.items.length) { view.append(h('p', { class: 'muted' }, 'Nenhum produto encontrado.')); return; }
  view.append(h('div', { class: 'grid' }, data.items.map((p) => h('article', { class: 'product-card' },
    p.image_url ? h('img', { src: p.image_url, alt: p.name }) : h('div', { class: 'noimg' }, 'Sem imagem'),
    h('div', {}, link(`${base}/produto/${p.id}`, p.name), h('div', {}, money(p.price_cents)))))));
}

async function productPage(view, slug, base, id) {
  const p = await storeApi(slug, `/products/${id}`);
  view.append(h('p', {}, link(base, '← Voltar')), h('h1', {}, p.name));
  if (p.images[0]) view.append(h('img', { src: p.images[0].url, alt: p.name, style: 'max-width:320px;border-radius:10px' }));
  view.append(h('p', { class: 'stat' }, money(p.price_cents)), renderMarkdown(p.description_md));
  view.append(h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault();
    try {
      await storeApi(slug, '/cart/items', { method: 'POST', auth: true, body: { productId: id, quantity: Number(e.target.qty.value) } });
      flash(view, 'Produto adicionado ao carrinho.');
    } catch (error) {
      flash(view, error.status === 401 ? 'Entre na sua conta para comprar.' : error.message, true);
    }
  } }, field('Quantidade', h('input', { name: 'qty', type: 'number', min: 1, max: 100, value: 1 })), h('button', { type: 'submit', disabled: p.stock < 1 }, p.stock < 1 ? 'Indisponível' : 'Adicionar ao carrinho')));
}

async function cartPage(view, slug, base) {
  const cart = await storeApi(slug, '/cart', { auth: true });
  view.append(h('h1', {}, 'Seu carrinho'));
  const reload = () => { clear(view); cartPage(view, slug, base).catch((e) => flash(view, e.message, true)); };
  if (!cart.items.length) { view.append(h('p', { class: 'muted' }, 'Seu carrinho está vazio.'), link(base, 'Continuar comprando')); return; }
  view.append(table(['Produto', 'Preço', 'Quantidade', 'Subtotal', ''], cart.items.map((i) => h('tr', {},
    h('td', {}, i.name), h('td', {}, money(i.unitPriceCents)),
    h('td', {}, h('input', { type: 'number', value: i.quantity, max: 100, style: 'width:5rem', 'aria-label': `Quantidade de ${i.name}`, onchange: async (e) => {
      try { await storeApi(slug, `/cart/items/${i.id}`, { method: 'PATCH', auth: true, body: { quantity: Number(e.target.value) } }); reload(); } catch (error) { flash(view, error.message, true); }
    } })),
    h('td', {}, money(i.unitPriceCents * i.quantity)),
    h('td', {}, h('button', { class: 'secondary', onclick: async () => { await storeApi(slug, `/cart/items/${i.id}`, { method: 'DELETE', auth: true }); reload(); } }, 'Remover'))))));
  view.append(h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault();
    try { await storeApi(slug, '/cart/coupon', { method: 'POST', auth: true, body: { code: e.target.code.value } }); reload(); } catch (error) { flash(view, error.message, true); }
  } }, field('Cupom de desconto', h('input', { name: 'code', value: cart.couponCode ?? '' })), h('button', { type: 'submit', class: 'secondary' }, 'Aplicar')));
  view.append(h('div', { class: 'card' },
    h('div', {}, `Subtotal: ${money(cart.subtotalCents)}`), h('div', {}, `Desconto: ${money(cart.discountCents)}`), h('div', { class: 'stat' }, `Total: ${money(cart.totalCents)}`)));
  view.append(h('h2', {}, 'Pagamento'));
  view.append(h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    const f = e.target;
    const body = {};
    if (f.gift.value.trim()) body.giftCardCode = f.gift.value.trim();
    if (f.number.value.trim()) { body.cardNumber = f.number.value.trim(); body.cardExpiry = f.expiry.value.trim(); body.cardCvc = f.cvc.value.trim(); }
    try {
      const r = await storeApi(slug, '/checkout', { method: 'POST', auth: true, body });
      clear(view).append(h('h1', {}, 'Pedido confirmado!'), h('p', {}, `Total pago: ${money(r.totalCents)}`), link(`${base}/pedidos`, 'Ver meus pedidos'));
    } catch (error) { flash(view, error.message, true); }
  } },
  field('Cartão-presente (opcional)', h('input', { name: 'gift', placeholder: 'GIFT-...' })),
  h('div', { class: 'row' },
    field('Número do cartão', h('input', { name: 'number', inputmode: 'numeric', autocomplete: 'cc-number', placeholder: '4242 4242 4242 4242' })),
    field('Validade (MM/AA)', h('input', { name: 'expiry', autocomplete: 'cc-exp', placeholder: '12/30' })),
    field('CVC', h('input', { name: 'cvc', autocomplete: 'cc-csc', placeholder: '123', style: 'width:6rem' }))),
  h('button', { type: 'submit' }, 'Finalizar compra')));
}

async function authPage(view, slug, base) {
  view.append(h('h1', {}, 'Entrar ou criar conta'));
  const done = (data) => { sessionStorage.setItem(tokenKey(slug), data.accessToken); location.assign(base); };
  view.append(h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    try { done(await storeApi(slug, '/auth/login', { method: 'POST', body: { email: e.target.email.value, password: e.target.password.value } })); } catch (error) { flash(view, error.message, true); }
  } }, h('h2', {}, 'Já tenho conta'), field('E-mail', h('input', { name: 'email', type: 'email', required: true })), field('Senha', h('input', { name: 'password', type: 'password', required: true })), h('button', { type: 'submit' }, 'Entrar')));
  view.append(h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    const f = e.target;
    try { done(await storeApi(slug, '/auth/register', { method: 'POST', body: { name: f.name.value, email: f.email.value, password: f.password.value, phone: f.phone.value || undefined } })); } catch (error) { flash(view, error.message, true); }
  } }, h('h2', {}, 'Criar conta'), field('Nome', h('input', { name: 'name', required: true })), field('E-mail', h('input', { name: 'email', type: 'email', required: true })),
  field('Telefone', h('input', { name: 'phone' })), field('Senha (mínimo 8 caracteres)', h('input', { name: 'password', type: 'password', minlength: 8, required: true })), h('button', { type: 'submit' }, 'Criar conta')));
}

async function ordersPage(view, slug) {
  const data = await storeApi(slug, '/orders', { auth: true });
  view.append(h('h1', {}, 'Meus pedidos'));
  view.append(data.items.length ? table(['Pedido', 'Situação', 'Total', 'Data'], data.items.map((o) => h('tr', {},
    h('td', {}, o.id.slice(0, 8)), h('td', {}, statusBadge(o.status)), h('td', {}, money(o.total_cents)), h('td', {}, dateOnly(o.created_at))))) : h('p', { class: 'muted' }, 'Você ainda não fez pedidos.'));
}
