# Guia de reprodução manual

A própria `qa-investigar` prepara o roteiro. `close` grava um HTML escuro independente por achado, além do relatório geral e do JSON da sessão. Use o campo `guides` da resposta ou abra o link em `.qa/report.html`. O painel estático gerado por `dashboard` também oferece os links. O navegador não se conecta ao sistema de teste. O guia contém desenhos, não capturas. As evidências originais ficam no diretório da execução.

## Exemplo de fechamento

Exemplo fictício para uma leitura de saldo. Ajuste os rótulos ao que foi observado. No exemplo, E1 é a execução em que a tela apresentou a divergência.

```json
{
  "summary": "A baixa deixou uma unidade a menos.",
  "findings": [{
    "title": "A reserva de uma unidade desconta duas",
    "run": "E1",
    "steps": "Com cinco unidades no item 7, reserve uma e consulte o saldo.",
    "expected": "4 unidades",
    "observed": "3 unidades",
    "source": "Manual de estoque, seção Reservas, versão do laboratório",
    "alternative": "Uma reserva anterior poderia explicar a diferença.",
    "impact": "Uma unidade disponível fica fora da venda.",
    "guide": {
      "setup": "Restaure o item 7 com cinco unidades livres e sem reservas anteriores.",
      "rule": "Cada reserva desconta somente a quantidade solicitada.",
      "severity": "média",
      "control": "Sem a reserva, a leitura deve continuar em cinco.",
      "steps": [
        {
          "title": "Abra o item",
          "screen": "Estoque",
          "kind": "row",
          "target": "Item 7",
          "fields": [["Disponível", "5"]],
          "instruction": "Na lista de estoque, selecione o item 7.",
          "expected": "A ficha do item deve mostrar cinco unidades livres."
        },
        {
          "title": "Reserve uma unidade",
          "screen": "Ficha do item",
          "kind": "button",
          "target": "Reservar",
          "fields": [["Quantidade", "1"]],
          "instruction": "Informe uma unidade e clique em Reservar uma única vez.",
          "expected": "Uma reserva deve ser registrada e o saldo deve cair para quatro."
        }
      ]
    }
  }],
  "discarded": [],
  "limitations": []
}
```

A comparação final é acrescentada automaticamente. Com `guide` ausente, o guia usa o relato textual original e o resultado da investigação. Missões sem achados recebem `guides: []`. Relatórios já fechados não são reescritos.

## Como representar um passo

- Em `guide.steps`, use entre 1 e 24 passos. Cada um traz `title` (até 120 caracteres), `instruction` e `expected` (até 800 cada). Use nomes e valores de teste revisados.
- `screen` é um título opcional. `fields` aceita até oito pares de rótulo e valor, ambos textos. `kind` aceita `row`, `button`, `field`, `api` ou `read` (padrão). Indique `target` para destacar o controle ou a operação. Ele é opcional em `read`.
- O campo opcional `at` é o número, a partir de 1, do passo observado no experimento do achado. A CLI verifica se a observação existe e se é compatível com o tipo de ilustração. O investigador confere o significado dos rótulos, a ordem e a justificativa da regra.
- Se houver apenas API, instrua como reproduzir pelo cliente autorizado. Por exemplo, mostre `POST /calcular` e os campos necessários da entrada sintética. Nunca invente o caminho pela tela. Se a regra for ambígua, explique a dúvida no relatório e aguarde a revisão.
- A gravidade opcional aceita `baixa`, `média`, `alta` ou `crítica`. Justifique em `impact`. Em `control`, diferencie um teste sugerido de um teste já executado. Use a referência exata em `source`.

## Como localizar uma massa compatível

O operador declara o SQLite **sintético local** e as colunas permitidas na missão, conforme [experimentos](experiments.md). Se houver autorização e necessidade, faça a busca antes de investigar, por exemplo com o passo abaixo dentro de um `run`.

```json
{"action":"database","table":"items","columns":["id"],"where":{"qty":5,"reserved":0},"limit":3}
```

Se essa for a primeira etapa da E2, inclua em `guide` o campo `"database":{"run":"E2","step":1,"idColumn":"id"}`. A referência pode pertencer a outra execução da mesma sessão. A CLI verifica plano e resultado pelos hashes, confere a leitura e exibe o SELECT parametrizado, sem os valores dos filtros. A busca é limitada. Confira `hasMore` e a identificação antes de usar um candidato.

Omitir `idColumn` evita divulgar identificadores. Quando necessário, escolha uma coluna selecionada com nome `id`, `codigo`, `code` ou final `_id`, contendo apenas inteiros ou códigos sintéticos curtos. Até três aparecem no guia. Não use identificadores privados. Sem autorização ou dados correspondentes, registre a limitação e solicite a preparação ao responsável. Abrir o HTML não dispara novas leituras. Uma leitura anterior não garante o estado atual.

## Validação humana

Verifique a preparação antes de reproduzir. A simulação visual avança localmente e não executa operações. Depois do teste manual, preencha o parecer e baixe o texto antes de recarregar a página. Para registrar a revisão oficial, use [qa-revisar](../skills/qa-revisar/SKILL.md) e o fluxo de [revisão, chamado e reteste](ciclo.md). Não inclua dados pessoais, credenciais ou conteúdo bruto da base nos textos do guia. Revise a saída antes de compartilhá-la.
