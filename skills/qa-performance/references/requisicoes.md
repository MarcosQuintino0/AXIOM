# Arquivo de requisições

Usado por `diagnosticar` (`--requisicoes`) e `comparar` (`--equivalencia`). Guarde-o fora das fontes.

```json
{
  "usuarios": {
    "consulta": {
      "caminho": "/api/auth/login",
      "corpo": { "email": "consulta@loja.test", "senha": "${SENHA_API}" },
      "campo_token": "token"
    }
  },
  "requisicoes": [
    { "metodo": "GET", "caminho": "/api/itens?page=0&size=10", "usuario": "consulta" },
    { "metodo": "GET", "caminho": "/api/itens?page=0&size=100", "usuario": "consulta" }
  ],
  "ignorar": ["content[].atualizadoEm"]
}
```

- `${NOME}` no corpo do login vem de variável de ambiente. Nunca escreva a senha.
- `ignorar` lista só campos que mudam a cada chamada. Não use para esconder diferença de comportamento.
- A comparação de respostas cobre somente os `GET`, incluindo posição dos itens. Varie página, tamanho, filtros, usuário de outro cliente e casos vazios ou de erro.
- O diagnóstico repete cada requisição várias vezes com o mesmo corpo. Para escrita, use um corpo que aceite repetição.
- A CLI não compara o efeito de uma escrita no banco, por isso uma mudança em `POST`, `PUT`, `PATCH` ou `DELETE` não chega a `comprovado`.
- Em `comparar`, ao menos um `GET` precisa casar com `--api` e responder com sucesso. As outras rotas servem de controle. As consultas são contadas nas requisições que casam com `--api`. Inclua pelo menos duas, com volumes diferentes, para ver se elas crescem com os dados.
- Sem `--equivalencia`, a comparação não pode ser `comprovado`.
