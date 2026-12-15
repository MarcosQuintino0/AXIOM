# Formato compacto de achados.json

Obrigatório por achado: `id`, `titulo`, `severidade` (critica|alta|media|baixa|info; pode faltar se houver `cvss`), `confianca` (confirmada|provavel|hipotese), `resumo`, `impacto`, `evidencia`, `poc.passos[{comando, esperado}]`, `poc.corrigido`.
Recomendado: `cvss` (vetor CVSS 3.1; a CLI calcula nota e gravidade e rejeita `severidade` que difira em mais de um nível sem `justificativa_gravidade`), `cwe` (define categoria OWASP, texto de "por que importa" e correção padrão), `componentes[{arquivo, linha}]`, `endpoints`, `correcao` (específica), `justificativa_gravidade`, `cadeia_com` (ids), `ferramentas`.
Forma curta de passo: `"comando => resultado esperado"` (texto simples). `cobertura.notas` guarda itens do laboratório que não são falhas.
Topo do arquivo: `preparacao` com `variaveis[{nome, descricao, bash, powershell}]` e `arquivos[{nome, conteudo}]`. `BASE` (endereço da missão) já vem pronta; defina `TOKEN_A`, senhas de teste etc. com o comando que as obtém. Em `bash` use `export NOME=...` e em `powershell` `$env:NOME = ...` quando a variável for lida por `qa seguranca rajada`. Scripts e pedidos de rajada (`{"method":"POST","url":"$BASE/x/{i}","headers":{},"body":"...","n":20,"campos":["saldo"]}`) vão em `poc.arquivos[{nome, conteudo}]` e aparecem por inteiro no relatório.
Opcional: `pre_condicoes`, `poc.vulneravel`, `poc.restauracao`, `por_que_importa`, `categoria`, `referencias`. Os padrões entram sozinhos quando faltam.

```json
{
  "preparacao": {
    "variaveis": [
      {
        "nome": "TOKEN_A",
        "descricao": "Token do usuário de teste da loja A.",
        "bash": "TOKEN_A=$(curl -s -X POST $BASE/api/login -H 'Content-Type: application/json' -d '{\"email\":\"a@teste.local\",\"senha\":\"teste123\"}' | jq -r .token)",
        "powershell": "$TOKEN_A = (curl.exe -s -X POST \"$BASE/api/login\" -H 'Content-Type: application/json' -d '{\"email\":\"a@teste.local\",\"senha\":\"teste123\"}' | ConvertFrom-Json).token"
      }
    ]
  },
  "achados": [
    {
      "id": "F1",
      "titulo": "Qualquer lojista lê pedidos de outra loja",
      "cvss": "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N",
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
          {
            "comando": "curl -s -H \"Authorization: Bearer $TOKEN_A\" $BASE/api/orders/2",
            "esperado": "200 e o pedido da loja B"
          }
        ],
        "corrigido": "404 ou 403"
      },
      "cadeia_com": []
    }
  ],
  "hipoteses_descartadas": [
    { "hipotese": "SQL injection em /search", "motivo": "consulta parametrizada" }
  ],
  "cobertura": { "categorias": ["autorizacao", "injecao"], "lacunas": ["upload não testado"] },
  "metricas": { "minutos": 11 }
}
```

## Padrão de prova de conceito

- Use variáveis (`$TOKEN_A`, `$BASE`) e defina cada uma em `preparacao`: a CLI rejeita variável ou script não definidos, para que um leigo rode tudo de cima para baixo. Nunca escreva segredos reais.
- O alvo da requisição (a URL do `curl`) precisa estar no escopo. URLs dentro de corpo, cabeçalho ou parâmetro são dados e podem apontar para qualquer lugar.
- Prefira `curl`. O relatório orienta usar `curl.exe` no PowerShell.
- Mostre a falha com poucas requisições (para corrida, até 10 simultâneas). Sem laços longos, carga, extração de dados nem comandos que apaguem algo.
- Informe o resultado visto com e sem a falha e como desfazer, se algo foi criado (`poc.restauracao`).
- Um achado `confirmada` só existe se a prova foi executada e reproduzida.

## Gravidade

- Segredo fixo que a aplicação realmente usa para assinar ou autenticar (chave de token, chave de sessão) é falha real; reproduza forjando um token de teste.
- Credencial ou senha de infraestrutura local de teste em compose, env ou seed é `baixa` ou `info`, com uma nota. Não superestime segredos sintéticos de laboratório.
