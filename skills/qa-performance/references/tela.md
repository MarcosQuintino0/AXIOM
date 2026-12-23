# Prova pela tela

`qa performance tela` abre a tela em um Chrome ou Edge já instalado, com perfil vazio, e guarda em `.qa/performance/<produto>/telas/<id>/` a tela, a aba Network (F12) e os tempos de cada visita.

## Na missão

Campo `telas`:

```json
{
  "telas": {
    "local": { "endereco": "http://127.0.0.1:5173", "permitir": ["POST /api/auth/login"] },
    "RLS": { "endereco": "https://rls.exemplo.com", "autorizado_por": "Quem autorizou", "permitir": ["POST /api/auth/login"] }
  }
}
```

- `permitir` lista só as escritas necessárias para abrir a tela, em geral o login. As demais são bloqueadas e aparecem na saída do comando.
- Endereço que não é local exige `autorizado_por`, `https` e autorização vigente. Nomes que indicam produção são recusados.

## Roteiro

```json
{
  "nome": "Pedidos > Lista",
  "api": "GET /api/v1/orders",
  "caminho": "/pedidos",
  "visitas": 5,
  "entrar": [
    { "abrir": "/login" },
    { "preencher": "#usuario", "valor": "consulta.teste" },
    { "preencher": "#senha", "valor": "${SENHA_API}" },
    { "clicar": "button[type=submit]" },
    { "esperar": "table" }
  ],
  "pronto": "table tbody tr",
  "esconder": [".email"]
}
```

- `api` é o mesmo texto usado em `comparar` e no achado.
- `pronto` só pode aparecer quando os dados chegam. Um seletor que já existe com a tela vazia mede errado.
- `esconder` cobre dados pessoais. Se um seletor não for encontrado, o comando recusa o print.
- `${NOME}` vem do ambiente do processo e não é gravado.

## Comandos

```text
qa performance tela --missao missao.json --roteiro tela.json --ambiente local --versao original --id pedidos-antes
qa performance tela --missao missao.json --roteiro tela.json --ambiente local --versao lote --id pedidos-depois
qa performance tela --missao missao.json --roteiro tela.json --ambiente RLS --id pedidos-rls
```

No ambiente local, deixe o frontend no ar, apontando para `api.endereco`. A CLI restaura a massa, sobe e encerra a versão da API. Nunca rode durante uma comparação. No compartilhado não use `--versao`: ela vale o que estiver publicado lá.

## Limites

- Login em outro domínio (SSO) e tela que recebe os dados por WebSocket não funcionam. Registre a tela como não verificada.
- Um frontend que guarda o login só na memória volta para a entrada a cada visita.
- Se a tela chamar a API mais de uma vez, vale a primeira chamada que terminar.
- Poucas visitas oscilam. Use a tela como prova do que o usuário vê, não para decidir se houve ganho.
