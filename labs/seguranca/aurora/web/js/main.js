import { api, clear, flash, h, refreshSession, session, ApiError } from './lib.js';
import { renderStaff, staffRoutes } from './staff.js';
import { renderStore } from './store.js';

const root = document.getElementById('app');

export const app = {
  me: null,
  navigate(path, { replace = false } = {}) {
    if (replace) history.replaceState({}, '', path); else history.pushState({}, '', path);
    render();
  },
};

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-link]');
  if (link && !event.metaKey && !event.ctrlKey && link.target !== '_blank') {
    event.preventDefault();
    app.navigate(link.getAttribute('href'));
  }
});
window.addEventListener('popstate', render);

export const link = (href, text, attrs = {}) => h('a', { href, 'data-link': '', ...attrs }, text);

function applyTheme(preferences) {
  document.documentElement.dataset.theme = preferences?.theme === 'dark' ? 'dark' : 'light';
}

async function loadMe() {
  if (!session.token) {
    if (!session.hint || !(await refreshSession())) { session.clear(); return null; }
  }
  try {
    app.me = await api('/me');
    applyTheme(app.me.preferences);
    return app.me;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) { session.clear(); return null; }
    throw error;
  }
}

function authShell(title, ...children) {
  return h('main', { class: 'auth-page' }, h('div', { class: 'brand' }, 'Aurora'), h('div', { class: 'card' }, h('h1', {}, title), children));
}

function loginPage() {
  const params = new URLSearchParams(location.search);
  const returnTo = params.get('returnTo');
  const box = h('div');
  let mfaToken = null;

  const finish = (data) => {
    session.token = data.accessToken;
    app.me = null;
    if (returnTo && returnTo.startsWith('/')) location.assign(returnTo);
    else app.navigate('/', { replace: true });
  };

  const codeForm = h('form', { hidden: true, onsubmit: async (e) => {
    e.preventDefault();
    try {
      const data = await api('/auth/mfa/verify', { method: 'POST', body: { code: e.target.code.value.trim() }, token: mfaToken });
      finish(data);
    } catch (error) { flash(box, error.message, true); }
  } },
  h('p', { class: 'muted' }, 'Digite o código de 6 dígitos do seu aplicativo autenticador.'),
  h('label', {}, 'Código', h('input', { name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', required: true })),
  h('button', { type: 'submit' }, 'Verificar'));

  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email: e.target.email.value, password: e.target.password.value }, token: null });
      if (data.mfaRequired) { mfaToken = data.mfaToken; form.hidden = true; codeForm.hidden = false; return; }
      finish(data);
    } catch (error) { flash(box, error.message, true); }
  } },
  h('label', {}, 'E-mail', h('input', { name: 'email', type: 'email', autocomplete: 'username', required: true })),
  h('label', {}, 'Senha', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
  h('button', { type: 'submit' }, 'Entrar'),
  h('p', {}, link('/esqueci-senha', 'Esqueci minha senha'), ' · ', h('a', { href: '/cadastro' }, 'Criar uma loja')));
  box.append(form, codeForm);
  return authShell('Entrar na Aurora', box);
}

function forgotPage() {
  const box = h('div');
  box.append(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api('/auth/password/forgot', { method: 'POST', body: { email: e.target.email.value }, token: null });
      flash(box, 'Enviamos um link de redefinição para o seu e-mail.');
    } catch (error) { flash(box, error.message, true); }
  } },
  h('label', {}, 'E-mail da conta', h('input', { name: 'email', type: 'email', required: true })),
  h('button', { type: 'submit' }, 'Enviar link'),
  h('p', {}, link('/login', 'Voltar para o login'))));
  return authShell('Recuperar senha', box);
}

function resetPage() {
  const token = new URLSearchParams(location.search).get('token') ?? '';
  const box = h('div');
  box.append(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api('/auth/password/reset', { method: 'POST', body: { token, password: e.target.password.value }, token: null });
      flash(box, 'Senha alterada. Você já pode entrar.');
    } catch (error) { flash(box, error.message, true); }
  } },
  h('label', {}, 'Nova senha (mínimo 8 caracteres)', h('input', { name: 'password', type: 'password', minlength: 8, required: true })),
  h('button', { type: 'submit' }, 'Salvar nova senha'),
  h('p', {}, link('/login', 'Ir para o login'))));
  return authShell('Nova senha', box);
}

async function invitePage(token) {
  const box = h('div');
  let invite;
  try { invite = await api(`/invites/${encodeURIComponent(token)}`, { token: null }); } catch (error) {
    box.append(h('p', {}, error.message), link('/login', 'Ir para o login'));
    return authShell('Convite', box);
  }
  box.append(h('p', {}, `Você foi convidado(a) para a equipe de ${invite.tenantName} como ${invite.role}.`));
  box.append(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST', token: null, body: { name: e.target.name?.value, password: e.target.password.value } });
      clear(box).append(h('p', {}, 'Convite aceito!'), link('/login', 'Entrar na Aurora'));
    } catch (error) { flash(box, error.message, true); }
  } },
  h('p', { class: 'muted' }, invite.email),
  invite.hasAccount ? null : h('label', {}, 'Seu nome', h('input', { name: 'name', required: true, minlength: 2 })),
  h('label', {}, invite.hasAccount ? 'Sua senha atual' : 'Crie uma senha (mínimo 8 caracteres)', h('input', { name: 'password', type: 'password', required: true, minlength: 8 })),
  h('button', { type: 'submit' }, 'Aceitar convite')));
  return authShell('Aceitar convite', box);
}

export async function render() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  window.scrollTo(0, 0);
  if (path.startsWith('/loja/')) {
    clear(root).append(await renderStore(path));
    return;
  }
  if (path === '/login') { clear(root).append(loginPage()); return; }
  if (path === '/esqueci-senha') { clear(root).append(forgotPage()); return; }
  if (path === '/redefinir-senha') { clear(root).append(resetPage()); return; }
  if (path.startsWith('/convite/')) { clear(root).append(await invitePage(path.split('/')[2])); return; }
  if (!app.me && !(await loadMe())) { app.navigate('/login', { replace: true }); return; }
  if (!staffRoutes.some((r) => r.test(path))) { clear(root).append(h('main', { class: 'auth-page' }, h('div', { class: 'card' }, h('h1', {}, 'Página não encontrada'), link('/', 'Voltar ao painel')))); return; }
  clear(root).append(await renderStaff(path, app));
}

export function logout() {
  api('/auth/logout', { method: 'POST' }).catch(() => undefined).finally(() => {
    session.clear();
    app.me = null;
    app.navigate('/login', { replace: true });
  });
}

export { applyTheme };
render();
