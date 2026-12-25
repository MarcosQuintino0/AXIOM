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
    { "metodo": "GET", "caminho": "/api/itens?page=0&size=100", "usuario": "consulta" },
    {
      "metodo": "POST",
      "caminho": "/api/pedidos",
      "usuario": "consulta",
      "corpo": { "itens": [{ "id": 1, "quantidade": 1 }] },
      "cabecalhos": { "Idempotency-Key": "{{unico}}" }
    }
  ],
  "ignorar": ["content[].atualizadoEm"]
}
```

- `${NOME}` no corpo do login vem de variável de ambiente. Nunca escreva a senha.
- `cabecalhos` é opcional. `{{unico}}` vira um identificador novo em cada chamada. Login vai sempre em `usuarios`: `Authorization` e `Cookie` são recusados aqui.
- `ignorar` lista só campos que mudam a cada chamada. Não use para esconder diferença de comportamento. Corpos de erro costumam trazer hora e código de rastreio (como `timestamp` e `correlationId`): confira isso antes da primeira comparação. Se a lista mudar depois, com o mesmo `--id`, o relatório mostra as listas anteriores.
- A comparação de respostas cobre os `GET` e as chamadas com `"leitura": true`, incluindo posição dos itens. As escritas só entram no `diagnosticar`: no `comparar` são ignorados e não preparam nada. Se a API exige um passo anterior (abrir um período, aceitar um termo), deixe esse estado pronto na massa, pelo `restaurar`. Varie página, tamanho, filtros, usuário de outro cliente e casos vazios ou de erro. Um `GET` recusado com 4xx entra na comparação de respostas, mas não na contagem de consultas.
- O diagnóstico repete cada requisição várias vezes com o mesmo corpo. Para escrita, use um corpo que aceite repetição.
- A CLI não compara o efeito de uma escrita no banco, por isso uma mudança em `POST`, `PUT`, `PATCH` ou `DELETE` não chega a `comprovado`.
- Um `POST` que só consulta, como um relatório ou uma busca, recebe `"leitura": true` e pode ser comprovado. A CLI confere no banco e recusa a chamada que gravou ou travou registros. Todas as chamadas dessa API precisam da marca.
- Na prova rápida (`--rapido`), a primeira leitura que casa com `--api` é a cronometrada. As outras servem para comparar as respostas.
- Em `comparar`, ao menos uma leitura precisa casar com `--api` e responder com sucesso. As outras rotas servem de controle. As consultas são contadas nas requisições que casam com `--api`. Inclua pelo menos duas, com volumes diferentes, para ver se elas crescem com os dados.
- Use nas requisições os mesmos caminhos, filtros e tamanhos do teste de carga. Se incluir um caso maior, o relatório escreve "até N consultas": cite no texto qual caso é esse.
- Sem `--equivalencia`, a comparação não pode ser `comprovado`.
