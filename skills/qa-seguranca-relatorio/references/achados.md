# Formato compacto de achados.json

Obrigatório por achado: `id`, `titulo`, `severidade` (critica|alta|media|baixa|info; pode faltar se houver `cvss`), `confianca` (confirmada|provavel|hipotese), `resumo`, `impacto`, `evidencia`, `poc.passos[{comando, esperado}]`, `poc.corrigido`.
Recomendado: `cvss` (vetor CVSS 3.1; a CLI calcula nota e gravidade e rejeita `severidade` que difira em mais de um nível sem `justificativa_gravidade`), `cwe` (define categoria OWASP, texto de "por que importa" e correção padrão), `componentes[{arquivo, linha}]` (`linha` é o número da linha dentro desse arquivo, a partir de 1; o arquivo precisa estar dentro de uma fonte da missão, sem `..`), `endpoints`, `correcao` (específica), `justificativa_gravidade`, `cadeia_com` (ids), `ferramentas`.
Forma curta de passo: `"comando => resultado esperado"` (texto simples). `cobertura.notas` guarda itens do laboratório que não são falhas.
Variáveis: `BASE` e `FONTES` (primeira fonte da missão) já vêm prontas. Defina as demais em `preparacao.variaveis`, de forma curta: `"TOKEN_A => export TOKEN_A=$(curl -s ...)"`. PowerShell não é aceito (o relatório orienta usar o Git Bash). Dados, pedidos de rajada e roteiros vão em `poc.arquivos[{nome, conteudo}]` (só `.json`, `.txt`, `.csv`) e aparecem inteiros no relatório; cálculos usam `node qa-calc.mjs`. Pedido de rajada: `{"method":"GET","url":"$BASE/x/{i}","n":5,"campos":["saldo"],"variaveis":["TOKEN_A"]}`; `variaveis` lista só o que o pedido lê do ambiente (além de `BASE`).
Opcional: `pre_condicoes`, `usos` (onde o código vulnerável é usado, `"arquivo:linha - nota"`), `poc.vulneravel`, `poc.restauracao` (lista de comandos executáveis, como `curl -s -X DELETE $BASE/x/$ID`, ou o `comando_reset` da missão; obrigatório quando a prova muda dados, ou `poc.sem_alteracao_persistente` com o motivo), `por_que_importa`, `categoria`, `referencias`. Os padrões entram sozinhos quando faltam. A gravidade é explicada em português a partir do vetor CVSS.

Exemplo mínimo (copie e ajuste):

```json
{
  "preparacao": {
    "variaveis": [
      "TOKEN_A => export TOKEN_A=$(curl -s -X POST $BASE/api/login -H 'Content-Type: application/json' -d '{\"email\":\"a@teste.local\",\"senha\":\"teste123\"}' | node qa-calc.mjs json-get token)"
    ]
  },
  "achados": [
    {
      "id": "F1",
      "titulo": "Qualquer lojista lê pedidos de outra loja",
      "cvss": "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:N/A:N",
      "confianca": "confirmada",
      "cwe": ["CWE-639"],
      "componentes": [{ "arquivo": "src/orders.js", "linha": 42 }],
      "resumo": "Trocar o número do pedido na URL mostra pedidos de outras lojas.",
      "impacto": "Um lojista lê nomes, endereços e valores de todos os pedidos da plataforma.",
      "evidencia": "GET /api/orders/2 com token da loja A devolveu 200 com o pedido da loja B.",
      "correcao": "Filtrar a busca pelo tenant do usuário logado.",
      "poc": {
        "passos": [
          "curl -s -H \"Authorization: Bearer $TOKEN_A\" $BASE/api/orders/2 => 200 e o pedido da loja B"
        ],
        "corrigido": "404 ou 403"
      }
    }
  ]
}
```

A CLI lista todos os problemas de uma vez, cada um com a correção sugerida. Corrija todos e rode de novo.

## Padrão de prova de conceito

- Use variáveis (`$TOKEN_A`, `$BASE`) e defina cada uma em `preparacao`: a CLI rejeita variável ou script não definidos, para que um leigo rode tudo de cima para baixo. Nunca escreva segredos reais.
- O alvo da requisição (a URL do `curl`) precisa estar no escopo. URLs dentro de corpo, cabeçalho ou parâmetro são dados e podem apontar para qualquer lugar.
- Use `curl`; no Windows, o relatório orienta usar o Git Bash.
- Mostre a falha com poucas requisições (para corrida use `qa seguranca rajada`: com intensidade seguro até 5, com ativo até `rajada_max` da missão, padrão 20, máximo 50). Sem laços longos, carga, extração de dados nem comandos que apaguem algo.
- Informe o resultado visto com e sem a falha e como desfazer, se algo foi criado (`poc.restauracao`).
- Um achado `confirmada` só existe se a prova foi executada e reproduzida.

## Gravidade

- Segredo fixo que a aplicação realmente usa para assinar ou autenticar (chave de token, chave de sessão) é falha real; reproduza forjando um token de teste.
- Credencial ou senha de infraestrutura local de teste em compose, env ou seed é `baixa` ou `info`, com uma nota. Não superestime segredos sintéticos de laboratório.
