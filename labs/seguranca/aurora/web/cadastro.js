const form = document.getElementById('signup-form');
const status = document.getElementById('signup-status');

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = 'Criando sua loja...';
  const data = Object.fromEntries(new FormData(form));
  const response = await fetch('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const body = await response.json().catch(() => ({}));
  if (response.ok) {
    status.textContent = 'Loja criada! Redirecionando para o login...';
    setTimeout(() => { window.location.href = '/login'; }, 1200);
  } else {
    status.textContent = body.error || 'Não foi possível criar a loja.';
  }
});
