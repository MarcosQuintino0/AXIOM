# Formato compacto de achados.json

Obrigatório por achado: `id`, `titulo`, `severidade` (critica|alta|media|baixa|info), `confianca` (confirmada|provavel|hipotese), `resumo`, `impacto`, `evidencia`, `poc.passos[{comando, esperado}]`, `poc.corrigido`.
Recomendado: `cwe` (define categoria OWASP, texto de "por que importa" e correção padrão), `componentes[{arquivo, linha}]`, `endpoints`, `correcao` (específica), `justificativa_gravidade`, `cadeia_com` (ids), `ferramentas`.
Opcional: `pre_condicoes`, `poc.vulneravel`, `poc.restauracao`, `por_que_importa`, `categoria`, `referencias`. Os padrões entram sozinhos quando faltam.

```json
{
  "achados": [
    {
      "id": "F1",
      "titulo": "Qualquer lojista lê pedidos de outra loja",
      "severidade": "alta",
      "confianca": "confirmada",
      "cwe": ["CWE-639"],
      "componentes": [{ "arquivo": "src/orders.js", "linha": 42 }],
      "endpoints": ["GET /api/orders/:id"],
      "resumo": "Trocar o número do pedido na URL mostra pedidos de outras lojas.",
      "impacto": "Um lojista lê nomes, endereços e valores de todos os pedidos da plataforma.",
      "justificativa_gravidade": "Dados pessoais de clientes de outras empresas, sem nenhum privilégio especial.",
      "evidencia": "GET /api/orders/2 com token da loja A devolveu 200 com o pedido da loja B.",
      "correcao": "Filtrar a busca pelo tenant do usuário logado.",
      "poc": {
        "pre_condicoes": ["Duas lojas de teste, A e B, com um pedido cada."],
        "passos": [
          { "comando": "curl -s -H \"Authorization: Bearer $TOKEN_A\" http://127.0.0.1:8088/api/orders/2", "esperado": "200 e o pedido da loja B" }
        ],
        "corrigido": "404 ou 403"
      },
      "cadeia_com": []
    }
  ],
  "hipoteses_descartadas": [{ "hipotese": "SQL injection em /search", "motivo": "consulta parametrizada" }],
  "cobertura": { "categorias": ["autorizacao", "injecao"], "lacunas": ["upload não testado"] },
  "metricas": { "minutos": 11 }
}
```

## Padrão de prova de conceito

- Use variáveis de shell (`$TOKEN_A`, `$BASE`) para credenciais de teste. Nunca escreva segredos reais.
- Prefira `curl`. O relatório orienta usar `curl.exe` no PowerShell.
- Mostre a falha com poucas requisições (para corrida, até 10 simultâneas). Sem laços longos, carga, extração de dados nem comandos que apaguem algo.
- Informe o resultado visto com e sem a falha e como desfazer, se algo foi criado (`poc.restauracao`).
- Um achado `confirmada` só existe se a prova foi executada e reproduzida.
