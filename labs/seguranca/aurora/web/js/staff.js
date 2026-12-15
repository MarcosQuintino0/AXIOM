import { api, clear, dateOnly, dateTime, flash, h, imageNode, money, renderMarkdown, ROLE_LABELS, session, statusBadge, table } from './lib.js';
import { applyTheme, link, logout } from './main.js';

const ROUTES = [
  [/^\/$/, 'dashboard'],
  [/^\/produtos$/, 'products'],
  [/^\/produtos\/[0-9a-f-]{36}$/, 'productDetail'],
  [/^\/pedidos$/, 'orders'],
  [/^\/pedidos\/[0-9a-f-]{36}$/, 'orderDetail'],
  [/^\/faturas$/, 'invoices'],
  [/^\/clientes$/, 'customers'],
  [/^\/relatorios$/, 'reports'],
  [/^\/cupons$/, 'coupons'],
  [/^\/exportacoes$/, 'exportsPage'],
  [/^\/webhooks$/, 'webhooks'],
  [/^\/chaves-api$/, 'apiKeys'],
  [/^\/equipe$/, 'team'],
  [/^\/preferencias$/, 'preferences'],
  [/^\/admin$/, 'admin'],
];

export const staffRoutes = ROUTES.map(([re]) => re);

const NAV = [
  ['/', 'Painel', null],
  ['/produtos', 'Produtos', null],
  ['/pedidos', 'Pedidos', null],
  ['/faturas', 'Faturas', null],
  ['/clientes', 'Clientes', ['owner', 'manager', 'seller']],
  ['/relatorios', 'Relatórios', ['owner', 'manager']],
  ['/cupons', 'Cupons e cartões', ['owner', 'manager']],
  ['/exportacoes', 'Exportações', ['owner']],
  ['/webhooks', 'Webhooks', ['owner']],
  ['/chaves-api', 'Chaves de API', ['owner']],
  ['/equipe', 'Equipe', ['owner']],
  ['/preferencias', 'Preferências', null],
];

export async function renderStaff(path, app) {
  const me = app.me;
  const main = h('div', { class: 'content' });
  const nav = h('nav', {}, NAV.filter(([, , roles]) => !roles || roles.includes(me.role)).map(([href, label]) =>
    link(href, label, { class: path === href || (href !== '/' && path.startsWith(`${href}/`)) ? 'active' : '' })));
  if (me.platformAdmin) nav.append(link('/admin', 'Administração', { class: path === '/admin' ? 'active' : '' }));

  const tenantSelect = h('select', { 'aria-label': 'Loja ativa', onchange: async (e) => {
    try {
      const data = await api('/auth/switch-tenant', { method: 'POST', body: { tenantId: e.target.value } });
      session.token = data.accessToken;
      app.me = null;
      app.navigate('/', { replace: true });
    } catch (error) { flash(main, error.message, true); }
  } }, me.tenants.map((t) => h('option', { value: t.id, selected: t.id === me.tenant?.id }, `${t.name} (${ROLE_LABELS[t.role]})`)));

  const searchForm = h('form', { onsubmit: (e) => {
    e.preventDefault();
    app.navigate(`/produtos?search=${encodeURIComponent(e.target.q.value)}`);
  } }, h('input', { type: 'search', name: 'q', placeholder: 'Buscar produtos', 'aria-label': 'Buscar produtos' }), h('button', { type: 'submit', class: 'secondary' }, 'Buscar'));

  const shell = h('div', { class: 'shell' },
    h('aside', { class: 'sidebar' }, h('div', { class: 'brand' }, 'Aurora'), nav),
    h('div', {},
      h('div', { class: 'topbar' }, searchForm, h('span', { class: 'spacer' }), tenantSelect,
        h('span', { class: 'muted' }, me.user.name), h('button', { class: 'secondary', onclick: logout }, 'Sair')),
      main));

  const name = ROUTES.find(([re]) => re.test(path))[1];
  try {
    await pages[name](main, path, app);
  } catch (error) {
    flash(main, error.message ?? 'Erro ao carregar a página', true);
  }
  return shell;
}

const can = (app, ...roles) => roles.includes(app.me.role);
const field = (label, input) => h('label', {}, label, input);

function badgeRole(role) { return h('span', { class: 'badge' }, ROLE_LABELS[role] ?? role); }

async function openInvoice(number) {
  const response = await api(`/invoices/by-number/${number}/pdf`, { raw: true });
  if (!response.ok) throw new Error('Não foi possível abrir a fatura');
  const blob = await response.blob();
  window.open(URL.createObjectURL(blob), '_blank');
}

function ordersTable(items) {
  if (!items.length) return h('p', { class: 'muted' }, 'Nenhum pedido encontrado.');
  return table(['Pedido', 'Cliente', 'Rótulo', 'Situação', 'Total', 'Data'], items.map((o) => h('tr', {},
    h('td', {}, link(`/pedidos/${o.id}`, o.id.slice(0, 8))), h('td', {}, o.customer_name ?? 'Consumidor final'), h('td', {}, o.label ?? '—'),
    h('td', {}, statusBadge(o.status)), h('td', {}, money(o.total_cents)), h('td', {}, dateOnly(o.created_at)))));
}

const pages = {
  async dashboard(main, _path, app) {
    main.append(h('h1', {}, `Olá, ${app.me.user.name.split(' ')[0]}`));
    if (can(app, 'owner', 'manager')) {
      const s = await api('/reports/summary');
      main.append(h('div', { class: 'grid' },
        h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Receita (pedidos pagos, despachados, entregues ou reembolsados em parte)'), h('div', { class: 'stat' }, money(s.revenueCents))),
        h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Pedidos pagos'), h('div', { class: 'stat' }, s.paidOrders)),
        h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Aguardando pagamento'), h('div', { class: 'stat' }, s.awaitingPayment))));
      main.append(h('h2', {}, 'Estoque baixo'));
      main.append(s.lowStock.length ? table(['Produto', 'Estoque'], s.lowStock.map((p) => h('tr', {}, h('td', {}, link(`/produtos/${p.id}`, p.name)), h('td', {}, p.stock)))) : h('p', { class: 'muted' }, 'Nenhum produto com estoque baixo.'));
    }
    const orders = await api('/orders');
    main.append(h('h2', {}, 'Pedidos recentes'));
    main.append(ordersTable(orders.items.slice(0, 8)));
  },

  async products(main, _path, app) {
    main.append(h('h1', {}, 'Produtos'));
    const params = new URLSearchParams(location.search);
    const listBox = h('div');
    const searchInput = h('input', { type: 'search', value: params.get('search') ?? '', placeholder: 'Nome ou SKU' });
    const sortSelect = h('select', {}, [['name', 'Nome'], ['price_asc', 'Menor preço'], ['price_desc', 'Maior preço'], ['stock', 'Menor estoque'], ['newest', 'Mais recentes']].map(([v, l]) => h('option', { value: v }, l)));
    const load = async () => {
      const data = await api(`/products?search=${encodeURIComponent(searchInput.value)}&sort=${sortSelect.value}`);
      clear(listBox).append(table(['', 'SKU', 'Produto', 'Preço', 'Estoque', 'Situação'], data.items.map((p) => h('tr', {},
        h('td', {}, p.image_url ? imageNode(p.image_url, null, p.name) : null),
        h('td', {}, p.sku), h('td', {}, link(`/produtos/${p.id}`, p.name)), h('td', {}, money(p.price_cents)), h('td', {}, p.stock),
        h('td', {}, p.active ? 'Ativo' : 'Inativo')))));
    };
    main.append(h('div', { class: 'row' }, field('Buscar', searchInput), field('Ordenar por', sortSelect), h('button', { onclick: load }, 'Aplicar')));
    await load();
    main.append(listBox);
    if (can(app, 'owner', 'manager')) {
      main.append(h('h2', {}, 'Novo produto'));
      main.append(h('form', { class: 'card', onsubmit: async (e) => {
        e.preventDefault();
        const f = e.target;
        try {
          const created = await api('/products', { method: 'POST', body: {
            sku: f.sku.value, name: f.name.value, descriptionMd: f.description.value,
            priceCents: Math.round(Number(f.price.value.replace(',', '.')) * 100), stock: Number(f.stock.value), active: true } });
          app.navigate(`/produtos/${created.id}`);
        } catch (error) { flash(main, error.message, true); }
      } },
      h('div', { class: 'row' }, field('SKU', h('input', { name: 'sku', required: true })), field('Nome', h('input', { name: 'name', required: true })),
        field('Preço (R$)', h('input', { name: 'price', required: true, inputmode: 'decimal' })), field('Estoque', h('input', { name: 'stock', type: 'number', min: 0, value: 0, required: true }))),
      field('Descrição (Markdown)', h('textarea', { name: 'description', rows: 3 })),
      h('button', { type: 'submit' }, 'Criar produto')));
      main.append(h('h2', {}, 'Importar produtos (CSV)'));
      main.append(h('div', { class: 'card' },
        h('p', { class: 'muted' }, 'Colunas: sku,name,price,stock[,description]. Produtos com SKU existente são atualizados.'),
        h('input', { type: 'file', accept: '.csv,text/csv', onchange: async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          try {
            const result = await api('/products/import', { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: await file.text() });
            flash(main, `Importação concluída: ${result.created} criados, ${result.updated} atualizados${result.errors.length ? `, ${result.errors.length} com erro` : ''}.`);
            await load();
          } catch (error) { flash(main, error.message, true); }
        } })));
    }
  },

  async productDetail(main, path, app) {
    const id = path.split('/')[2];
    const p = await api(`/products/${id}`);
    const editable = can(app, 'owner', 'manager');
    main.append(h('p', {}, link('/produtos', '← Produtos')), h('h1', {}, p.name));
    main.append(h('div', { class: 'card' }, h('div', { class: 'muted' }, `SKU ${p.sku} · ${money(p.price_cents)} · estoque ${p.stock}`), renderMarkdown(p.description_md)));
    if (editable) {
      main.append(h('form', { class: 'card', onsubmit: async (e) => {
        e.preventDefault();
        const f = e.target;
        try {
          await api(`/products/${id}`, { method: 'PATCH', body: { name: f.name.value, descriptionMd: f.description.value,
            priceCents: Math.round(Number(f.price.value.replace(',', '.')) * 100), stock: Number(f.stock.value), active: f.active.checked } });
          app.navigate(`/produtos/${id}`, { replace: true });
        } catch (error) { flash(main, error.message, true); }
      } },
      h('h2', {}, 'Editar'),
      h('div', { class: 'row' }, field('Nome', h('input', { name: 'name', value: p.name, required: true })), field('Preço (R$)', h('input', { name: 'price', value: (p.price_cents / 100).toFixed(2), required: true })),
        field('Estoque', h('input', { name: 'stock', type: 'number', min: 0, value: p.stock }))),
      field('Descrição (Markdown)', h('textarea', { name: 'description', rows: 4, value: p.description_md })),
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', name: 'active', checked: p.active }), 'Produto ativo'),
      h('div', {}, h('button', { type: 'submit' }, 'Salvar'))));
    }
    main.append(h('h2', {}, 'Galeria'));
    const gallery = h('div', { class: 'gallery' }, p.images.map((img) => h('figure', {},
      imageNode(img.url, img.mime, p.name, { vector: true }),
      editable ? h('button', { class: 'secondary', onclick: async () => {
        await api(`/products/${id}/images/${img.id}`, { method: 'DELETE' });
        app.navigate(`/produtos/${id}`, { replace: true });
      } }, 'Remover') : null)));
    main.append(p.images.length ? gallery : h('p', { class: 'muted' }, 'Nenhuma imagem enviada.'));
    if (editable) {
      main.append(h('div', { class: 'card' }, h('label', {}, 'Enviar imagem (PNG, JPEG, WebP ou SVG até 1 MB)',
        h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', onchange: async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          const form = new FormData();
          form.append('file', file);
          try { await api(`/products/${id}/images`, { method: 'POST', body: form }); app.navigate(`/produtos/${id}`, { replace: true }); } catch (error) { flash(main, error.message, true); }
        } }))));
    }
  },

  async orders(main, _path, app) {
    main.append(h('h1', {}, 'Pedidos'));
    const listBox = h('div');
    const statusSelect = h('select', {}, h('option', { value: '' }, 'Todos'), ['awaiting_payment', 'paid', 'fulfilled', 'delivered', 'cancelled', 'refunded', 'partially_refunded'].map((s) => h('option', { value: s }, s.replaceAll('_', ' '))));
    const load = async () => {
      const data = await api(`/orders${statusSelect.value ? `?status=${statusSelect.value}` : ''}`);
      clear(listBox).append(ordersTable(data.items));
    };
    main.append(h('div', { class: 'row' }, field('Situação', statusSelect), h('button', { onclick: load }, 'Filtrar')));
    await load();
    main.append(listBox);
    if (can(app, 'owner', 'manager', 'seller')) {
      const [products, customers, labels] = await Promise.all([api('/products'), api('/customers'), api('/labels')]);
      const rows = h('div');
      const addRow = () => rows.append(h('div', { class: 'row', 'data-line': '' },
        h('select', { name: 'product' }, products.items.filter((p) => p.active).map((p) => h('option', { value: p.id }, `${p.name} — ${money(p.price_cents)}`))),
        h('input', { name: 'qty', type: 'number', min: 1, value: 1, 'aria-label': 'Quantidade' })));
      addRow();
      main.append(h('h2', {}, 'Novo pedido'));
      main.append(h('form', { class: 'card', onsubmit: async (e) => {
        e.preventDefault();
        const f = e.target;
        const items = [...rows.querySelectorAll('[data-line]')].map((r) => ({ productId: r.querySelector('[name=product]').value, quantity: Number(r.querySelector('[name=qty]').value) }));
        try {
          const created = await api('/orders', { method: 'POST', body: { customerId: f.customer.value || null, label: f.label.value || null, couponCode: f.coupon.value || null, items } });
          app.navigate(`/pedidos/${created.id}`);
        } catch (error) { flash(main, error.message, true); }
      } },
      h('div', { class: 'row' },
        field('Cliente', h('select', { name: 'customer' }, h('option', { value: '' }, 'Consumidor final'), customers.items.map((c) => h('option', { value: c.id }, c.name)))),
        field('Rótulo da loja', h('select', { name: 'label' }, h('option', { value: '' }, '—'), labels.items.map((l) => h('option', { value: l.name }, l.name)))),
        field('Cupom', h('input', { name: 'coupon', placeholder: 'opcional' }))),
      rows,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'secondary', onclick: addRow }, 'Adicionar item'), h('button', { type: 'submit' }, 'Criar pedido'))));
    }
  },

  async orderDetail(main, path, app) {
    const id = path.split('/')[2];
    const d = await api(`/orders/${id}`);
    const o = d.order;
    main.append(h('p', {}, link('/pedidos', '← Pedidos')), h('h1', {}, 'Pedido ', o.id.slice(0, 8), ' ', statusBadge(o.status)));
    main.append(h('div', { class: 'card' },
      h('div', {}, `Cliente: ${d.customer?.name ?? 'Consumidor final'}`),
      h('div', {}, `Criado em ${dateTime(o.created_at)}${o.label ? ` · ${o.label}` : ''}`),
      h('div', {}, `Subtotal ${money(o.subtotal_cents)} · Desconto ${money(o.discount_cents)} · Total ${money(o.total_cents)}`),
      o.gift_card_cents ? h('div', {}, `Cartão-presente: ${money(o.gift_card_cents)} · Cartão de crédito: ${money(o.card_cents)}`) : null,
      d.invoice ? h('div', {}, h('button', { class: 'secondary', onclick: () => openInvoice(d.invoice.number).catch((e) => flash(main, e.message, true)) }, `Abrir fatura ${d.invoice.number}`)) : null));

    const act = (label, action, cls = '') => h('button', { class: cls, onclick: async () => {
      try { await api(`/orders/${id}/${action}`, { method: 'POST' }); app.navigate(`/pedidos/${id}`, { replace: true }); } catch (error) { flash(main, error.message, true); }
    } }, label);
    const actions = h('div', { class: 'row' });
    if (can(app, 'owner', 'manager') && o.status === 'awaiting_payment') actions.append(act('Registrar pagamento', 'pay'));
    if (can(app, 'owner', 'manager', 'seller') && ['paid', 'awaiting_payment'].includes(o.status)) actions.append(act('Despachar', 'fulfill', o.status === 'paid' ? '' : 'secondary'));
    if (can(app, 'owner', 'manager') && o.status === 'fulfilled') actions.append(act('Marcar como entregue', 'deliver'));
    if (can(app, 'owner', 'manager') && ['awaiting_payment', 'paid'].includes(o.status)) actions.append(act('Cancelar pedido', 'cancel', 'danger'));
    main.append(actions);

    const refundable = can(app, 'owner', 'manager') && ['paid', 'fulfilled', 'delivered', 'partially_refunded'].includes(o.status);
    main.append(h('h2', {}, 'Itens'));
    const form = h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const items = d.items.map((i) => ({ itemId: i.id, quantity: Number(e.target.elements[`q_${i.id}`]?.value || 0) })).filter((i) => i.quantity > 0);
      if (!items.length) { flash(main, 'Informe ao menos uma quantidade para reembolsar.', true); return; }
      try {
        const r = await api(`/orders/${id}/refunds`, { method: 'POST', body: { items } });
        flash(main, `Reembolso de ${money(r.amountCents)} registrado.`);
        setTimeout(() => app.navigate(`/pedidos/${id}`, { replace: true }), 4000);
      } catch (error) { flash(main, error.message, true); }
    } },
    table(['Item', 'Preço', 'Qtd', 'Reembolsados', refundable ? 'Reembolsar' : ''], d.items.map((i) => h('tr', {},
      h('td', {}, i.name), h('td', {}, money(i.unit_price_cents)), h('td', {}, i.quantity), h('td', {}, i.refunded_qty),
      h('td', {}, refundable && i.refunded_qty < i.quantity ? h('input', { name: `q_${i.id}`, type: 'number', min: 0, max: i.quantity - i.refunded_qty, value: 0, style: 'width:5rem' }) : '')))),
    refundable ? h('p', {}, h('button', { type: 'submit' }, 'Registrar reembolso parcial')) : null);
    main.append(form);
    if (d.refunds.length) {
      main.append(h('h2', {}, 'Reembolsos'), table(['Data', 'Valor'], d.refunds.map((r) => h('tr', {}, h('td', {}, dateTime(r.created_at)), h('td', {}, money(r.amount_cents))))));
    }
  },

  async invoices(main) {
    main.append(h('h1', {}, 'Faturas'));
    const data = await api('/invoices');
    main.append(table(['Número', 'Cliente', 'Total', 'Emissão', ''], data.items.map((i) => h('tr', {},
      h('td', {}, i.number), h('td', {}, i.customer_name), h('td', {}, money(i.total_cents)), h('td', {}, dateOnly(i.issued_at)),
      h('td', {}, h('button', { class: 'secondary', onclick: () => openInvoice(i.number).catch((e) => flash(main, e.message, true)) }, 'Abrir PDF'))))));
  },

  async customers(main, _path, app) {
    main.append(h('h1', {}, 'Clientes'));
    const data = await api('/customers');
    const full = can(app, 'owner', 'manager');
    main.append(table(['Nome', 'E-mail', 'Documento', 'Telefone', full ? 'Observações' : ''], data.items.map((c) => h('tr', {},
      h('td', {}, c.name), h('td', {}, c.email), h('td', {}, c.documentNumber ?? '—'), h('td', {}, c.phone ?? '—'), h('td', {}, full ? (c.notes ?? '') : '')))));
    main.append(h('h2', {}, 'Novo cliente'));
    main.append(h('form', { class: 'card', onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api('/customers', { method: 'POST', body: { name: f.name.value, email: f.email.value, documentNumber: f.doc.value || null, phone: f.phone.value || null } });
        app.navigate('/clientes', { replace: true });
      } catch (error) { flash(main, error.message, true); }
    } }, h('div', { class: 'row' }, field('Nome', h('input', { name: 'name', required: true })), field('E-mail', h('input', { name: 'email', type: 'email', required: true })),
      field('Documento', h('input', { name: 'doc' })), field('Telefone', h('input', { name: 'phone' }))), h('button', { type: 'submit' }, 'Cadastrar')));
  },

  async reports(main, _path, app) {
    main.append(h('h1', {}, 'Relatórios de vendas'));
    const out = h('div');
    const from = h('input', { type: 'date' });
    const to = h('input', { type: 'date' });
    const range = () => `from=${from.value || '2000-01-01'}&to=${to.value || '2100-01-01'}`;
    main.append(h('div', { class: 'row' }, field('De', from), field('Até', to), h('button', { onclick: async () => {
      const r = await api(`/reports/sales?${range()}`);
      clear(out).append(h('p', {}, `${r.orders} pedidos · ${money(r.totalCents)}`), table(['Dia', 'Pedidos', 'Receita (pedidos pagos, despachados, entregues ou reembolsados em parte)'], r.days.map((d) => h('tr', {}, h('td', {}, d.day), h('td', {}, d.orders), h('td', {}, money(d.revenueCents))))));
    } }, 'Gerar relatório')));
    main.append(out);
    main.append(h('h2', {}, 'Vendas por rótulo de loja'));
    const labels = await api('/labels');
    const labelBox = h('div');
    const labelSelect = h('select', {}, labels.items.map((l) => h('option', { value: l.id }, l.name)));
    main.append(h('div', { class: 'row' }, field('Rótulo', labelSelect), h('button', { onclick: async () => {
      if (!labelSelect.value) return;
      try {
        const r = await api(`/reports/sales-by-label?labelId=${labelSelect.value}&${range()}`);
        clear(labelBox).append(h('p', {}, `Rótulo: ${r.label}`), table(['Dia', 'Pedidos', 'Receita (centavos)'], r.days.map((d) => h('tr', {}, h('td', {}, d.day), h('td', {}, d.orders), h('td', {}, d.revenueCents)))));
      } catch (error) { flash(main, error.message, true); }
    } }, 'Ver vendas do rótulo')));
    main.append(labelBox);
    main.append(h('h2', {}, 'Rótulos cadastrados'));
    main.append(h('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      try { await api('/labels', { method: 'POST', body: { name: e.target.name.value } }); app.navigate('/relatorios', { replace: true }); } catch (error) { flash(main, error.message, true); }
    } }, field('Novo rótulo', h('input', { name: 'name', required: true, maxlength: 160 })), h('button', { type: 'submit' }, 'Adicionar')));
    main.append(h('ul', {}, labels.items.map((l) => h('li', {}, l.name, ' ', h('button', { class: 'secondary', onclick: async () => { await api(`/labels/${l.id}`, { method: 'DELETE' }); app.navigate('/relatorios', { replace: true }); } }, 'Remover')))));
  },

  async coupons(main, _path, app) {
    main.append(h('h1', {}, 'Cupons e cartões-presente'));
    const [coupons, cards] = await Promise.all([api('/coupons'), api('/gift-cards')]);
    main.append(h('h2', {}, 'Cupons'), table(['Código', 'Tipo', 'Valor', 'Situação'], coupons.items.map((c) => h('tr', {},
      h('td', {}, c.code), h('td', {}, c.kind === 'percent' ? 'Percentual' : 'Valor fixo'), h('td', {}, c.kind === 'percent' ? `${c.value}%` : money(c.value)),
      h('td', {}, h('button', { class: 'secondary', onclick: async () => { await api(`/coupons/${c.id}`, { method: 'PATCH', body: { active: !c.active } }); app.navigate('/cupons', { replace: true }); } }, c.active ? 'Ativo — desativar' : 'Inativo — ativar'))))));
    main.append(h('form', { class: 'row card', onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api('/coupons', { method: 'POST', body: { code: f.code.value, kind: f.kind.value, value: f.kind.value === 'percent' ? Number(f.value.value) : Math.round(Number(f.value.value.replace(',', '.')) * 100) } });
        app.navigate('/cupons', { replace: true });
      } catch (error) { flash(main, error.message, true); }
    } }, field('Código', h('input', { name: 'code', required: true })), field('Tipo', h('select', { name: 'kind' }, h('option', { value: 'percent' }, 'Percentual (%)'), h('option', { value: 'fixed' }, 'Valor fixo (R$)'))),
    field('Valor', h('input', { name: 'value', required: true })), h('button', { type: 'submit' }, 'Criar cupom')));
    main.append(h('h2', {}, 'Cartões-presente'), table(['Código', 'Saldo'], cards.items.map((c) => h('tr', {}, h('td', {}, c.code), h('td', {}, money(c.balance_cents))))));
    main.append(h('form', { class: 'row card', onsubmit: async (e) => {
      e.preventDefault();
      try {
        await api('/gift-cards', { method: 'POST', body: { code: e.target.code.value, balanceCents: Math.round(Number(e.target.balance.value.replace(',', '.')) * 100) } });
        app.navigate('/cupons', { replace: true });
      } catch (error) { flash(main, error.message, true); }
    } }, field('Código', h('input', { name: 'code', required: true })), field('Saldo (R$)', h('input', { name: 'balance', required: true })), h('button', { type: 'submit' }, 'Emitir cartão')));
  },

  async exportsPage(main, _path, app) {
    main.append(h('h1', {}, 'Exportações'));
    main.append(h('p', { class: 'muted' }, 'Os arquivos são gerados em segundo plano. O link de download expira em 15 minutos.'));
    const request = (kind, label) => h('button', { onclick: async () => {
      try { await api('/exports', { method: 'POST', body: { kind } }); app.navigate('/exportacoes', { replace: true }); } catch (error) { flash(main, error.message, true); }
    } }, label);
    main.append(h('div', { class: 'row' }, request('customers', 'Exportar clientes (CSV)'), request('orders', 'Exportar pedidos (CSV)'), h('button', { class: 'secondary', onclick: () => app.navigate('/exportacoes', { replace: true }) }, 'Atualizar')));
    const data = await api('/exports');
    main.append(table(['#', 'Tipo', 'Situação', 'Criada em', ''], data.items.map((x) => h('tr', {},
      h('td', {}, x.id), h('td', {}, x.kind === 'customers' ? 'Clientes' : 'Pedidos'), h('td', {}, statusBadge(x.status)), h('td', {}, dateTime(x.created_at)),
      h('td', {}, x.downloadUrl ? h('a', { class: 'button', href: x.downloadUrl }, 'Baixar') : '')))));
  },

  async webhooks(main, _path, app) {
    main.append(h('h1', {}, 'Webhooks'));
    const data = await api('/webhooks');
    const result = h('div');
    const urlInput = h('input', { name: 'url', type: 'url', required: true, placeholder: 'http://captura:8089/hook/minha-loja', style: 'min-width:22rem' });
    const events = h('div', {}, data.availableEvents.map((ev) => h('label', { class: 'inline' }, h('input', { type: 'checkbox', name: 'ev', value: ev, checked: ev === 'order.paid' }), ev)));
    const runTest = async (url) => {
      try {
        const r = await api('/webhooks/test', { method: 'POST', body: { url } });
        clear(result).append(h('div', { class: `flash${r.ok ? '' : ' error'}` }, `Resposta: ${r.status ?? 'sem resposta'} em ${r.durationMs} ms`), h('pre', { class: 'code' }, r.bodyPreview || '(corpo vazio)'));
      } catch (error) { flash(main, error.message, true); }
    };
    main.append(h('form', { class: 'card', onsubmit: async (e) => {
      e.preventDefault();
      const selected = [...e.target.querySelectorAll('input[name=ev]:checked')].map((i) => i.value);
      try {
        const created = await api('/webhooks', { method: 'POST', body: { url: urlInput.value, events: selected } });
        flash(main, `Webhook cadastrado. Segredo de assinatura: ${created.secret}`);
        setTimeout(() => app.navigate('/webhooks', { replace: true }), 2500);
      } catch (error) { flash(main, error.message, true); }
    } }, field('URL do endpoint', urlInput), events,
    h('div', { class: 'row' }, h('button', { type: 'submit' }, 'Cadastrar webhook'), h('button', { type: 'button', class: 'secondary', onclick: () => runTest(urlInput.value) }, 'Testar webhook'))));
    main.append(result);
    main.append(h('h2', {}, 'Endpoints'));
    main.append(table(['URL', 'Eventos', 'Ativo', ''], data.items.map((w) => h('tr', {},
      h('td', {}, w.url), h('td', {}, w.events.join(', ')), h('td', {}, w.active ? 'Sim' : 'Não'),
      h('td', {}, h('button', { class: 'secondary', onclick: () => runTest(w.url) }, 'Testar'), ' ',
        h('button', { class: 'secondary', onclick: async () => { await api(`/webhooks/${w.id}`, { method: 'PATCH', body: { active: !w.active } }); app.navigate('/webhooks', { replace: true }); } }, w.active ? 'Pausar' : 'Ativar'), ' ',
        h('button', { class: 'danger', onclick: async () => { await api(`/webhooks/${w.id}`, { method: 'DELETE' }); app.navigate('/webhooks', { replace: true }); } }, 'Excluir'))))));
    const deliveries = await api('/webhooks/deliveries');
    main.append(h('h2', {}, 'Histórico de entregas'));
    main.append(table(['#', 'Evento', 'Destino', 'Situação', 'HTTP', 'Tentativas', 'Criada em'], deliveries.items.map((d) => h('tr', {},
      h('td', {}, d.id), h('td', {}, d.event), h('td', {}, d.url), h('td', {}, statusBadge(d.status)), h('td', {}, d.response_code ?? '—'), h('td', {}, d.attempts), h('td', {}, dateTime(d.created_at))))));
  },

  async apiKeys(main, _path, app) {
    main.append(h('h1', {}, 'Chaves de API'));
    main.append(h('p', { class: 'muted' }, 'Envie a chave no cabeçalho X-Api-Key. A chave completa só é exibida na criação.'));
    main.append(h('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const created = await api('/api-keys', { method: 'POST', body: { name: e.target.name.value } });
        flash(main, `Chave criada: ${created.key}`);
        setTimeout(() => app.navigate('/chaves-api', { replace: true }), 6000);
      } catch (error) { flash(main, error.message, true); }
    } }, field('Nome', h('input', { name: 'name', required: true, minlength: 2 })), h('button', { type: 'submit' }, 'Criar chave')));
    const data = await api('/api-keys');
    main.append(table(['Nome', 'Final', 'Criada em', 'Situação', ''], data.items.map((k) => h('tr', {},
      h('td', {}, k.name), h('td', {}, `…${k.last4}`), h('td', {}, dateTime(k.created_at)), h('td', {}, k.revoked_at ? 'Revogada' : 'Ativa'),
      h('td', {}, k.revoked_at ? '' : h('button', { class: 'danger', onclick: async () => { await api(`/api-keys/${k.id}`, { method: 'DELETE' }); app.navigate('/chaves-api', { replace: true }); } }, 'Revogar'))))));
  },

  async team(main, _path, app) {
    main.append(h('h1', {}, 'Equipe'));
    const data = await api('/team');
    main.append(table(['Nome', 'E-mail', 'Papel', ''], data.members.map((m) => h('tr', {},
      h('td', {}, m.name), h('td', {}, m.email),
      h('td', {}, m.id === app.me.user.id ? badgeRole(m.role) : h('select', { onchange: async (e) => {
        try { await api(`/team/members/${m.id}`, { method: 'PATCH', body: { role: e.target.value } }); flash(main, 'Papel atualizado.'); } catch (error) { flash(main, error.message, true); }
      } }, ['owner', 'manager', 'seller', 'viewer'].map((r) => h('option', { value: r, selected: r === m.role }, ROLE_LABELS[r])))),
      h('td', {}, m.id === app.me.user.id ? '' : h('button', { class: 'danger', onclick: async () => { await api(`/team/members/${m.id}`, { method: 'DELETE' }); app.navigate('/equipe', { replace: true }); } }, 'Remover'))))));
    main.append(h('h2', {}, 'Convites pendentes'));
    main.append(data.invites.length ? table(['E-mail', 'Papel', 'Expira em', ''], data.invites.map((i) => h('tr', {}, h('td', {}, i.email), h('td', {}, badgeRole(i.role)), h('td', {}, dateOnly(i.expires_at)),
      h('td', {}, h('button', { class: 'secondary', onclick: async () => { await api(`/team/invites/${i.id}`, { method: 'DELETE' }); app.navigate('/equipe', { replace: true }); } }, 'Cancelar'))))) : h('p', { class: 'muted' }, 'Nenhum convite pendente.'));
    main.append(h('h2', {}, 'Convidar pessoa'));
    main.append(h('form', { class: 'card row', onsubmit: async (e) => {
      e.preventDefault();
      try { await api('/team/invites', { method: 'POST', body: { email: e.target.email.value, role: e.target.role.value } }); app.navigate('/equipe', { replace: true }); } catch (error) { flash(main, error.message, true); }
    } }, field('E-mail', h('input', { name: 'email', type: 'email', required: true })),
    field('Papel', h('select', { name: 'role' }, ['manager', 'seller', 'viewer'].map((r) => h('option', { value: r }, ROLE_LABELS[r])))), h('button', { type: 'submit' }, 'Enviar convite')));
  },

  async preferences(main, _path, app) {
    main.append(h('h1', {}, 'Preferências'));
    const prefs = app.me.preferences;
    main.append(h('form', { class: 'card', onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const r = await api('/me/preferences', { method: 'PATCH', body: {
          theme: f.theme.value, language: f.language.value,
          notifications: { email: f.n_email.checked, orderPaid: f.n_paid.checked, lowStock: f.n_stock.checked },
          layout: { density: f.density.value },
        } });
        app.me.preferences = r.preferences;
        applyTheme(r.preferences);
        flash(main, 'Preferências salvas.');
      } catch (error) { flash(main, error.message, true); }
    } },
    h('div', { class: 'row' },
      field('Tema', h('select', { name: 'theme' }, h('option', { value: 'light', selected: prefs.theme === 'light' }, 'Claro'), h('option', { value: 'dark', selected: prefs.theme === 'dark' }, 'Escuro'))),
      field('Idioma', h('select', { name: 'language' }, h('option', { value: 'pt-BR', selected: prefs.language === 'pt-BR' }, 'Português (Brasil)'), h('option', { value: 'en-US', selected: prefs.language === 'en-US' }, 'English (US)'))),
      field('Densidade do painel', h('select', { name: 'density' }, h('option', { value: 'comfortable', selected: prefs.layout?.density !== 'compact' }, 'Confortável'), h('option', { value: 'compact', selected: prefs.layout?.density === 'compact' }, 'Compacta')))),
    h('div', {},
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', name: 'n_email', checked: prefs.notifications?.email }), 'Receber e-mails'),
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', name: 'n_paid', checked: prefs.notifications?.orderPaid }), 'Aviso de pedido pago'),
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', name: 'n_stock', checked: prefs.notifications?.lowStock }), 'Aviso de estoque baixo')),
    h('p', {}, h('button', { type: 'submit' }, 'Salvar preferências'))));

    main.append(h('h2', {}, 'Verificação em duas etapas'));
    const mfaBox = h('div', { class: 'card' });
    const enabled = app.me.user.mfaEnabled;
    const showSetup = async (body) => {
      const setup = await api('/auth/mfa/setup', { method: 'POST', body });
      clear(mfaBox).append(h('p', {}, 'Cadastre este segredo no seu aplicativo autenticador:'), h('pre', { class: 'code' }, setup.secret),
        h('form', { class: 'row', onsubmit: async (e) => {
          e.preventDefault();
          main.querySelectorAll('.flash').forEach((node) => node.remove());
          try {
            await api('/auth/mfa/enable', { method: 'POST', body: { code: e.target.code.value } });
            app.me = null;
            app.navigate('/preferencias', { replace: true });
          } catch (error) { flash(main, error.message, true); }
        } }, field('Código de 6 dígitos', h('input', { name: 'code', pattern: '[0-9]{6}', required: true })), h('button', { type: 'submit' }, 'Ativar')));
    };
    const credentials = (label, action) => h('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      main.querySelectorAll('.flash').forEach((node) => node.remove());
      const body = { password: e.target.password.value };
      if (e.target.code?.value) body.code = e.target.code.value;
      try { await action(body); } catch (error) { flash(main, error.message, true); }
    } }, field('Senha atual', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
    enabled ? field('Código atual', h('input', { name: 'code', pattern: '[0-9]{6}', required: true })) : null, h('button', { type: 'submit' }, label));
    mfaBox.append(h('p', {}, enabled ? 'A verificação em duas etapas está ativa nesta conta.' : 'Confirme sua senha para configurar a verificação em duas etapas.'),
      credentials(enabled ? 'Reconfigurar' : 'Configurar', showSetup));
    if (enabled) {
      mfaBox.append(credentials('Desativar', async (body) => { await api('/auth/mfa/disable', { method: 'POST', body }); app.me = null; app.navigate('/preferencias', { replace: true }); }));
    }
    main.append(mfaBox);

    main.append(h('h2', {}, 'Foto do perfil'));
    const avatarBox = h('div', { class: 'card' });
    if (app.me.user.hasAvatar) {
      const response = await api('/me/avatar', { raw: true });
      if (response.ok) avatarBox.append(h('img', { class: 'thumb', alt: 'Foto atual', src: URL.createObjectURL(await response.blob()) }));
    }
    avatarBox.append(h('label', {}, 'Enviar nova foto (PNG, JPEG ou SVG até 512 KB)', h('input', { type: 'file', accept: 'image/png,image/jpeg,image/svg+xml', onchange: async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const form = new FormData();
      form.append('file', file);
      try { await api('/me/avatar', { method: 'POST', body: form }); app.me = null; app.navigate('/preferencias', { replace: true }); } catch (error) { flash(main, error.message, true); }
    } })));
    main.append(avatarBox);
  },

  async admin(main) {
    main.append(h('h1', {}, 'Administração da plataforma'));
    const [stats, tenants, users] = await Promise.all([api('/platform/stats'), api('/platform/tenants'), api('/platform/users')]);
    main.append(h('div', { class: 'grid' },
      h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Lojas'), h('div', { class: 'stat' }, stats.tenants)),
      h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Usuários'), h('div', { class: 'stat' }, stats.users)),
      h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Pedidos'), h('div', { class: 'stat' }, stats.orders)),
      h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Volume'), h('div', { class: 'stat' }, money(stats.revenueCents)))));
    main.append(h('h2', {}, 'Lojas'), table(['ID', 'Nome', 'Endereço', 'Membros', 'Pedidos'], tenants.items.map((t) => h('tr', {}, h('td', {}, t.id), h('td', {}, t.name), h('td', {}, t.slug), h('td', {}, t.members), h('td', {}, t.orders)))));
    main.append(h('h2', {}, 'Usuários'), table(['Nome', 'E-mail', '2FA', 'Criado em'], users.items.map((u) => h('tr', {}, h('td', {}, u.name), h('td', {}, u.email), h('td', {}, u.mfa_enabled ? 'Sim' : 'Não'), h('td', {}, dateOnly(u.created_at))))));
  },
};
