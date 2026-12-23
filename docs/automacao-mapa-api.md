# Mapa da API na manutenção da automação

O mapa reúne, por operação, o que o inventário encontrou, o que o mapa de produto
revisou, o que o risco declara e o que a suíte provou. Ele não executa testes, não
acessa o produto e não concede aceite.

## Comando

```text
qa automation maintenance map PEDIDO.json [alias=diretorio ...]
```

Cada execução grava `mapa-api.json` e `mapa-api.html` em um instantâneo novo sob
`.qa/`, na raiz de QA. A suíte não é alterada. As mesmas entradas produzem
arquivos idênticos. A saída do comando informa a pasta, a impressão digital do
JSON, a situação e as contagens.

Os diretórios `alias=diretorio` são as fontes do inventário fora da raiz de QA,
como em `automation api discover`.

## Entradas

O pedido é o mesmo das outras operações de manutenção. Para o mapa, importam:

| Campo                                                       | Efeito quando presente                                | Sem ele                              |
| ----------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------ |
| `rules`, `requirements`                                     | Regras, casos e provas exigidas                       | Obrigatórios                         |
| `operations`                                                | Risco e famílias de teste                             | Famílias marcadas como não avaliadas |
| `inventory`                                                 | Operações encontradas nas fontes, inclusive sem regra | Só aparecem as citadas no pedido     |
| `catalog`                                                   | Dados oficiais do mapa de produto                     | Aprovação e revisão não informadas   |
| `evidence`, `current`                                       | Execução avaliada                                     | Nada conta como provado              |
| `baseline`, `history`, `trials`, `contract`, `changedFiles` | Comparação, histórico, eficácia e fila                | Seções vazias, com a explicação      |

## Como a situação do mapa é decidida

| Situação     | Quando                                                              |
| ------------ | ------------------------------------------------------------------- |
| **blocked**  | Provas, impacto ou eficácia bloqueados, ou há um achado bloqueante. |
| **review**   | Não há bloqueio e existe ao menos uma pendência da lista abaixo.    |
| **complete** | Não há bloqueio nem pendência nas entradas informadas.              |

Qualquer uma destas pendências leva a `review`:

- relatório de provas, impacto ou eficácia em revisão, ou um achado;
- qualquer item na fila de lacunas (`gaps`). A lacuna não vira bloqueio;
- resumo das comparações ausente ("não informado", nunca zero), cobertura
  diferente de `complete`, `reduced` maior que zero ou `withoutRequirement`
  maior que zero. `reduced: null` significa que não há referência e, sozinho,
  não é pendência.

`complete` não é aceite. A situação só descreve as entradas informadas, e o campo
`acceptance` continua sem conceder aprovação.

Exemplo: o inventário encontra `GET /reservas`, que não está no arquivo de
risco. O pedido informa as duas entradas:

```json
{
  "schema": 1,
  "project": "suite",
  "rules": "docs/regras.json",
  "requirements": "docs/requisitos.json",
  "inventory": "qa/fontes.json",
  "operations": "qa/operacoes.json",
  "under": { "delivery": "v1", "testRevision": "suite-1" },
  "evidence": [{ "id": "atual", "plan": "qa/plano.json", "report": "qa/relatorio.json" }],
  "current": "atual"
}
```

O mapa fica em `review`, com as lacunas `no-rule`, `no-requirement` e `no-plan`.
Esta entrada em `operations` de `qa/operacoes.json` fecha a lacuna `no-plan`:

```json
{
  "id": "listar",
  "method": "GET",
  "risk": "low",
  "traits": [],
  "rules": []
}
```

O `id` precisa estar ligado a `GET /reservas` na lista `operations` do arquivo de
requisitos, por exemplo
`{ "id": "listar", "endpoint": "GET /reservas", "clients": [] }`. As outras duas
lacunas continuam abertas até haver regra e requisito de prova revisados. O plano também
abre `family-gap`: a família Contrato é obrigatória mesmo em risco baixo.

## O que cada fato significa

Os fatos aparecem separados em cada requisito. Um teste verde não vale como regra
aprovada.

| Fato               | De onde vem                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| Aprovação da regra | Autoridade do critério oficial com o mesmo código e a mesma revisão da regra. Sem ele, "não informada". |
| Revisão do teste   | "Revisado no mapa" quando esse critério tem vínculo creditado.                                          |
| Execução           | Resultado e fases de cada tentativa, com run, repetição e nova tentativa.                               |
| Prova do requisito | A comparação exigida foi confirmada em todas as tentativas planejadas.                                  |
| Eficácia           | O ensaio mostrou que a prova acusa o defeito fornecido.                                                 |

A seção "Cobertura oficial do mapa de produto" copia o que o mapa de produto
informou. O mapa da API não a recalcula nem a mistura com as próprias contagens.

Na matriz de famílias:

- **provada**: todo requisito obrigatório da família está provado;
- **com falha** ou **em dúvida**: algum requisito falhou ou não é conclusivo;
- **lacuna**: a família é exigida e falta requisito, prova ou execução, ou a
  justificativa de "não se aplica" foi contestada;
- **declarada**: o arquivo de risco afirma cobrir, mas não há requisito;
- **não se aplica**, **recomendada** e **não avaliada**: conforme o plano de risco.

## Como ler a página

Abra `mapa-api.html` no navegador. A página funciona sem internet e sem
JavaScript. O seletor de tema alterna entre claro e escuro. Os símbolos e
rótulos permitem interpretar os estados mesmo sem distinguir as cores.

| Para descobrir           | Onde olhar                                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| O que a suíte comprovou? | Em **Visão geral**, compare os requisitos comprovados com os declarados. A situação da entrega continua separada.                         |
| Onde falta testar?       | Em **Tipos de teste por módulo**, siga a linha do grupo até suas operações. Cada célula conta uma combinação de operação e tipo de teste. |
| Qual comparação falhou?  | Em **Revisões**, confira o requisito, a fonte da regra e o próximo passo. A lista começa pelas falhas.                                    |
| Onde está a prova?       | Na matriz, abra a célula da operação. Siga a regra, o caso, o requisito e a tentativa.                                                    |

Por exemplo, uma suíte pode comprovar os dois requisitos declarados para
cadastrar um item e ainda ter uma lacuna de persistência. Para contar como persistência, a comparação deve ocorrer na etapa de releitura
(`readback`) e indicar `persistence`. Se o plano exige uma consulta após a gravação, confira se o teste já consulta o mesmo item e se
essa verificação está ligada ao requisito correto. Só uma nova geração com as
evidências necessárias pode mostrar a lacuna resolvida.

Em uma operação com lacunas de família, abra **Simular o fechamento de uma
lacuna**. A prévia mostra como ficariam os totais da operação e do módulo se
uma dessas famílias fosse comprovada e todo o resto permanecesse igual. Ela
não cria vínculos, não salva alterações e não concede aceite.

O agrupamento usa o primeiro trecho útil da rota, ignorando prefixos como
`api`, versões como `v1` e parâmetros de caminho. Assim, uma rota iniciada por
`/api/v1/itens` aparece em `itens`. Isso organiza a leitura sem alterar o
inventário. Regras sem operação e requisitos com operação não declarada ficam
em **Fora de operação**.

## Proposta de risco

```text
qa automation maintenance risks PEDIDO.json [alias=diretorio ...]
```

O comando usa o mesmo pedido do mapa e classifica todas as operações da união
entre inventário, requisitos e arquivo de risco. Ele não grava nada: o arquivo de
risco permanece como está e toda linha traz `approval: "not-granted"`.

Exemplo de arquivo de risco:

```json
{
  "schema": 1,
  "operations": [
    {
      "id": "cancelar",
      "method": "POST",
      "risk": "low",
      "traits": ["writes", "concurrent"],
      "rules": []
    }
  ]
}
```

Trecho da saída (abreviado):

```json
{
  "schema": 1,
  "kind": "automation-risks",
  "status": "review",
  "counts": {
    "operations": 1,
    "levels": { "high": 1, "medium": 0, "low": 0, "pending": 0 },
    "statuses": { "declared": 0, "proposal": 0, "divergent": 1, "pending": 0 }
  },
  "rows": [
    {
      "endpoint": "POST /reservas/{id}/cancelar",
      "ids": ["cancelar"],
      "proposed": "high",
      "declared": "low",
      "status": "divergent",
      "signals": [
        {
          "code": "trait-high",
          "level": "high",
          "justification": "Traços declarados: aceita ações concorrentes."
        }
      ],
      "questions": ["A proposta é alto e o declarado é baixo. O declarado continua válido?"],
      "approval": "not-granted"
    }
  ],
  "limitations": [
    "A proposta usa só sinais declarados ou estruturais. Ela não concede aceite nem altera o arquivo de risco."
  ]
}
```

A proposta é o maior nível entre os sinais. Sem sinal com nível, ela fica `null`.

| Código                                                      | Sinal                                                                 | Nível                |
| ----------------------------------------------------------- | --------------------------------------------------------------------- | -------------------- |
| `method-delete`                                             | Método DELETE                                                         | alto                 |
| `method-write`                                              | POST, PUT ou PATCH                                                    | médio                |
| `method-read`                                               | GET ou HEAD, inferido somente pelo método                             | baixo                |
| `path-item-action`                                          | Escrita em um sub-recurso de um item                                  | médio                |
| `path-word`                                                 | Palavra sensível no caminho, como "cancelar"                          | nenhum (sinal fraco) |
| `response-accepted`, `response-denied`, `response-conflict` | Contrato declara 202, 403 ou 409                                      | médio                |
| `numeric-input`                                             | Contrato recebe número em uma escrita                                 | médio                |
| `criterion-high`, `criterion-medium`, `criterion-low`       | Risco de um critério do mapa de produto                               | o do critério        |
| `trait-high`                                                | Exclui, calcula, arredonda, vários donos, perfis ou concorrência      | alto                 |
| `trait-medium`                                              | Grava, tem estados, assíncrona, repetível, datas ou falha recuperável | médio                |
| `required-effect`                                           | Efeito obrigatório no risco                                           | médio                |
| `protected-requirement`, `critical-requirement`             | Requisito com `protects` ou `critical`                                | alto                 |
| `linked-rule`                                               | Regra ligada                                                          | médio                |
| `dependents`, `many-dependents`                             | Uma ou duas operações dependem desta; três ou mais                    | médio; alto          |

Uma palavra do caminho não eleva o nível. Ela gera uma pergunta. Se o único outro
apoio fosse a leitura, a operação fica pendente em vez de baixa.

Situação de cada linha:

- **`declared`**: há risco declarado e a proposta não é maior.
- **`proposal`**: não há risco declarado, só proposta.
- **`divergent`**: a proposta é maior que o declarado. O declarado continua
  valendo até alguém decidir.
- **`pending`**: não há declarado nem proposta. Há uma pergunta explícita.

As linhas saem na ordem alto, pendente, médio e baixo (pelo maior entre declarado
e proposto) e depois por caminho. O relatório só fica `complete` quando há
inventário sem fonte indisponível, nenhum requisito aponta para operação não
declarada e todas as linhas são `declared`. Sem inventário, o escopo está
incompleto.

## Cobertura por campo e por acesso

Para repetir o planejamento híbrido, informe também `discovery` no arquivo de ligações. O valor é o caminho da saída de `api discover`. Ela pode acompanhar `fields` ou aparecer sozinha. A definição de cada item precisa corresponder ao plano recalculado.

Uma recusa com status declarado exige a comparação desse status HTTP na ação. As partes da prova precisam corresponder ao mesmo caso e às mesmas tentativas. O antes e o depois comparam o mesmo campo, a mesma entidade e o mesmo esperado. Uma comparação compartilhada por requisitos de nomes diferentes continua ambígua. Dúvidas de CSRF mantêm a revisão em aberto.

O pedido aceita `coverage`, o caminho de um arquivo na pasta de QA. Ele aponta
para os [candidatos por campo](automacao-candidatos.md), para a
[matriz de acesso](automacao-acesso.md) ou para os dois, e liga cada item a um
requisito.

```json
{
  "schema": 1,
  "fields": "qa/campos.json",
  "access": "qa/acesso.json",
  "links": [
    {
      "kind": "field",
      "id": "cancelar.body.motivo.omission.absent",
      "definition": "SHA256_DO_CANDIDATO",
      "requirement": "motivo-ausente"
    },
    {
      "kind": "access",
      "id": "cancelar.cliente.other.valid",
      "definition": "SHA256_DO_CASO",
      "requirement": "estado-antes-da-recusa",
      "proves": "before"
    }
  ]
}
```

Informe os arquivos de entrada, não a saída salva dos comandos. O mapa refaz os
planos. Copie `id` e `definition` da saída de `risk candidates` e `access plan`.

Um caso de acesso precisa de uma ligação para cada parte, em `proves`:

- `decision`: a resposta aprovada. Sempre exigida.
- As partes de `requiresProof`: `before`, `after`, `readback`,
  `no-protected-content`, `session-worked-before-end`,
  `session-refused-after-end`, `controlled-clock` e `cookie-attributes`.
- `same-entity` e `independent-read` não recebem ligação. O mapa confere se
  `before` e `after` usam a mesma `entity`. O passo de `before` é
  `preparation` ou `action`. O de `after` é `readback`, com etapa `persistence`.

A seção **Campos e decisões de acesso** mostra o caminho do item até o requisito,
a comparação e cada tentativa.

| Situação                         | Significado                                                 |
| -------------------------------- | ----------------------------------------------------------- |
| `proven`                         | Ligação atual e prova confirmada em todas as tentativas     |
| `partial`                        | Falta ligar alguma parte do caso de acesso                  |
| `failed`, `doubtful`, `unproven` | O requisito ligado falhou, está em dúvida ou não tem prova  |
| `unlinked`                       | Item só declarado no plano                                  |
| `stale`                          | A restrição ou a decisão mudou depois da ligação            |
| `mismatch`                       | Requisito inexistente, de outra operação ou no passo errado |
| `ambiguous`                      | O mesmo requisito foi ligado a mais de um item              |
| `undecided`, `conflict`          | O próprio plano está sem resposta ou em conflito            |

Um plano não informado aparece como "não informado", nunca como zero. Conflito na
matriz de acesso ou bloqueio no orçamento de candidatos deixa o mapa em
`blocked`. Item obrigatório sem prova deixa o mapa em `review`. As combinações de
pares ainda não aceitam ligação. Elas aparecem como planejadas e também mantêm o
mapa em `review`.

Cada operação traz `presence`: `confirmed` quando um contrato a declara,
`candidate` quando só há pista de código ou documento e `unknown` quando nenhuma
fonte do inventário a mostra.

## Lacunas, contagens e rodadas no mapa

O mapa usa a mesma classificação. Um risco proposto aparece com a palavra
"proposto" e um risco sem base aparece como "a definir". O campo `risk` do JSON
continua sendo só o declarado; os campos novos são `classification`, `links`,
`gaps` e `rounds`.

Contagens novas: células não avaliadas, operações sem plano de risco e requisitos
cujo caso não está no inventário. Cada operação mostra os casos ligados, os casos
sem requisito nela e os requisitos com caso ausente.

A seção "Lacunas por prioridade" agrupa por operação, com o próximo passo. A ordem
usa o risco declarado ou, na falta dele, o proposto (o texto diz qual); pendentes
vêm depois do alto. Dentro do mesmo nível, a ordem dos tipos é: falha, dúvida,
prova ausente, caso ausente, sem regra, sem requisito, família obrigatória sem
prova e sem plano. Células não avaliadas só existem em operação sem plano e
aparecem na lacuna "sem plano". As dez primeiras operações ficam abertas; as
demais, recolhidas.

"Situação das rodadas" resume as provas críticas com mudança sem aprovação, as
comparações executadas, o risco e as fichas para agentes. Um resumo ausente aparece como "não informado", nunca como zero.
Redução desconhecida aparece como "sem referência".

## Limites

- A proposta de risco não mede impacto de negócio. Ela usa apenas método, caminho,
  contrato e declarações, e precisa de decisão humana.
- Operações são unidas por método e caminho. O nome do parâmetro de caminho não
  importa; prefixos ou caminhos diferentes permanecem separados.
- A ligação entre regra e critério oficial depende de o critério usar o código e
  a revisão da regra.
- Valores esperados e observados, identificadores de entidades e tokens não são
  escritos. Textos livres passam pela ocultação de segredos, que reconhece
  padrões conhecidos e não substitui o uso de dados sintéticos.
- A ligação entre item e requisito é declarada por uma pessoa. O mapa confere a
  operação, o passo e a prova, mas não confere se a condição do requisito é a do
  item.
- O inventário é estático e pode não enxergar rotas montadas em execução.
