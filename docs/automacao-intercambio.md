# Intercâmbio com a base de conhecimento

`qa automation maintenance exchange PEDIDO.json` liga a manutenção da suíte à
[base local por produto](engenharia/onboarding.md) nos dois sentidos:

- **Da automação para a base:** transforma provas e divergências em propostas de
  registro, prontas para a prévia do onboarding.
- **Da base para a automação:** transforma um parecer confirmado ou uma regra
  revisada em sugestão de regressão protegida.

O comando só lê e imprime JSON. Não grava na base, na suíte ou no produto, e
`acceptance` é sempre `not-granted`.

## Experimentar com o exemplo

O exemplo cria uma pasta de QA sintética com uma suíte, um contrato de duas
regras e dois pedidos. `qa/intercambio.json` avalia uma entrega com defeito.
`qa/intercambio-corrigido.json` avalia a entrega corrigida.

```sh
npx tsx examples/automation-exchange/example.ts ../qa-intercambio
npm run --silent knowledge -- preview ../qa-intercambio scope.json catalog.json
npm run --silent knowledge -- apply ../qa-intercambio scope.json catalog.json TOKEN
npm run qa -- --root ../qa-intercambio automation maintenance exchange qa/intercambio.json
```

Substitua `TOKEN` pelo campo `token` da prévia. Sem aplicar o contrato antes, as
regras aparecem como `unavailable` e nada é proposto.

## Pedido

Guarde na pasta de QA, por exemplo em `qa/intercambio.json`.

```json
{
  "schema": 1,
  "maintenance": "qa/manutencao.json",
  "scope": "scope.json",
  "catalog": "catalog.json",
  "delivery": "v2",
  "source": "automacao-reservas",
  "responsible": "qa-reservas",
  "reviewer": "revisor-independente",
  "links": [
    {
      "rule": "RES-01",
      "revision": "3",
      "record": "kb:SUBSTITUA_PELO_ID",
      "digest": "SUBSTITUA_PELO_DIGEST"
    }
  ]
}
```

| Campo | Uso |
| --- | --- |
| `maintenance` | [Pedido de manutenção](automacao-manutencao.md#montar-o-pedido). Exige `current` e `under`. |
| `scope`, `catalog` | Concessão e catálogo do [onboarding](engenharia/onboarding.md), relativos à pasta de QA. |
| `delivery` | Entrega da captura atual que corresponde à `version` do escopo. |
| `source` | Prefixo das fontes propostas: letras minúsculas, números e hífen, até 40 caracteres. |
| `responsible` | Quem executa o próximo passo. |
| `reviewer` | Quem decide. Precisa diferir do responsável e do autor dos requisitos. |
| `links` | Opcional. Relação revisada entre a regra da suíte e um registro da base. |

`responsible` e `reviewer` são identificadores sem espaços, como os do parecer.
A comparação é pelo texto: use para o autor o mesmo identificador em
`requisitos.json`, ou a coincidência entre `Ana Silva` e `ana.silva` não será
percebida.

`record` e `digest` são os campos `id` e `digest` mostrados por
`npm run --silent knowledge -- view`. Em `links`, `revision` é a revisão da regra
no catálogo da suíte no dia em que a relação foi conferida.

O comando recusa o pedido quando a missão é cega, a organização, o produto ou a
entrega não coincidem, a captura não é a declarada em `under`, ou o catálogo
está à frente da base. Nesse último caso, sincronize e repita.

## Como ler a saída

`status` é `blocked`, `review` ou `up-to-date`. O último diz que não há nada a
decidir, não que a suíte foi aceita.

### `criteria`: a regra na base

| Estado | Significado | Efeito |
| --- | --- | --- |
| `linked` | Regra aprovada, vigente e igual à da revisão | Permite sugerir regressão |
| `unlinked` | Sem relação declarada | Propõe a observação e pede a relação |
| `not-a-rule` | O registro não é do tipo `rule` | Propõe a observação e pede a regra |
| `changed` | A regra ou o registro mudou desde a relação | Retém as propostas |
| `unavailable` | Registro ausente, sem permissão, revogado ou defasado | Retém as propostas |
| `conflict` | A base tem valores divergentes para a regra | Retém as propostas |

### `proposals`: o que pode ir para a base

| `kind` | `nature` | Origem |
| --- | --- | --- |
| `test` | `control` | Prova confirmada em todas as tentativas |
| `evidence` | `divergence` | Comparação que falhou |
| `evidence` | `control` | Contraste que demonstrou a detecção de um defeito conhecido |

Cada proposta é única por produto, versão, critério, efeito e revisão. Requisitos
repetidos são reunidos. `state` compara com a base: `new`, `known` (já está lá e
não volta ao material) ou `changed` (o resultado mudou). O texto cita a regra
por código e revisão, além de operação, endpoint, condição, etapa, alvo, campo,
casos, evidência, entrega e revisão de teste. A descrição da regra fica na suíte.
Os valores esperados, observados e de identidade da prova não são copiados.

O que não pode ser proposto aparece em `pending`, com motivo e próximo passo:
prova ausente ou duvidosa, requisito defasado, resultados contraditórios ou
texto com aparência de dado sensível.

### `material`: pronto para a prévia

1. Confira o conteúdo e grave cada item de `files` no `path` indicado.
2. Acrescente `catalogSources` às fontes do produto no catálogo.
3. O responsável pela missão decide se concede `missingGrants` em `scope.sources`.
4. Rode `preview`, confira e só então `apply`, como no
   [onboarding](engenharia/onboarding.md).
5. Repita o intercâmbio enquanto `remaining` for maior que zero.

Cada intercâmbio usa fontes novas, com nome derivado do conteúdo. Assim, uma
aplicação nunca substitui uma coleção existente. As fontes são sempre `test` ou
`evidence`: a consulta as apresenta como `observation` e nenhuma delas declara
valor de regra.

### `outdated`: o que ficou para trás

Lista registros de intercâmbios anteriores cuja regra foi revisada, cujo
resultado mudou ou que perderam a prova. Nada é removido. O responsável decide
pelo [fluxo da base](engenharia/conhecimento-produtos.md#sincronizar-com-segurança).

### `decisions` e `regressions`: a volta para a suíte

1. Depois de aplicar uma divergência, repita o comando. `decisions` traz um
   rascunho de [parecer](engenharia/parecer-conhecimento.md) com as referências
   exatas e os campos do revisor vazios. A base recusa o rascunho nesse estado.
2. O revisor independente reproduz o caso, preenche o parecer e o sincroniza em
   uma fonte `stored` do catálogo.
3. Repita o comando. `regressions` traz a sugestão com a fonte e o caso.

Um parecer só vale para uma divergência quando `derivedFrom` inclui diretamente
o registro da divergência e o registro da regra ligado agora, e
`review.references` traz o ID e o digest exatos dos dois. Se a divergência for
citada apenas como origem indireta, ou se a relação da regra passou para outro
registro, o resultado é `repeat-review` e `decisions` traz um novo rascunho.

O rascunho indica a divergência em `review.target`. Confirmá-la ou
refutá-la não decide se a regra está correta. Preserve esse alvo na
revisão. Pareceres sem alvo julgam todas as origens diretas. Se a regra
for refutada, a automação suspende a sugestão baseada nela e pede nova
revisão. Uma contestação do parecer também exige reavaliação.

O ID do rascunho varia com o alvo e os registros citados. Assim, o parecer novo pode
conviver com o antigo na mesma fonte `stored`. Depois que existe um parecer
válido, o antigo deixa de pedir a repetição. O revisor mantém o `id`,
`derivedFrom` e `review.references` como vieram no rascunho.

#### Preencher e sincronizar o parecer

Copie somente o objeto `item` do rascunho, sem `reviewer` e `nextStep`, para
`items` de um arquivo na pasta de QA, por exemplo `review.json`. No exemplo
abaixo, o revisor preencheu `source`, `origin`, `line`, `validFrom`, `validTo`,
`reviewedOn`, `author`, `reviewer`, `verdict` e `reason`. Os demais campos vêm
do rascunho. Substitua cada `SUBSTITUA_...` e use os valores da sua missão.

```json
{
  "organization": "laboratorio",
  "product": "reservas",
  "version": "2",
  "items": [
    {
      "id": "SUBSTITUA_PELO_ID_DO_RASCUNHO",
      "source": "pareceres",
      "kind": "decision",
      "origin": "parecer.md",
      "line": 1,
      "version": "2",
      "text": "Examinar se há divergência com a regra RES-01 revisão 3 na operação cancelar, campo status.",
      "validFrom": "2026-12-14",
      "validTo": "2027-01-14",
      "derivedFrom": [
        "SUBSTITUA_PELO_ID_DA_DIVERGENCIA",
        "SUBSTITUA_PELO_ID_DA_REGRA"
      ],
      "review": {
        "organization": "laboratorio",
        "product": "reservas",
        "revision": 2,
        "reviewedOn": "2026-12-14",
        "author": "qa-reservas",
        "reviewer": "revisor-independente",
        "verdict": "confirmed",
        "reason": "SUBSTITUA_PELA_JUSTIFICATIVA_DA_REPRODUCAO",
        "references": [
          {
            "id": "SUBSTITUA_PELO_ID_DA_DIVERGENCIA",
            "digest": "SUBSTITUA_PELO_DIGEST_DA_DIVERGENCIA"
          },
          {
            "id": "SUBSTITUA_PELO_ID_DA_REGRA",
            "digest": "SUBSTITUA_PELO_DIGEST_DA_REGRA"
          }
        ]
      }
    }
  ]
}
```

```sh
npm run --silent knowledge -- sync ../qa-intercambio scope.json review.json
```

- `source` é uma fonte `stored` do catálogo, concedida em `scope.sources`. No
  exemplo, `pareceres`.
- `verdict` é `confirmed` ou `refuted`. `author` e `reviewer` precisam ser
  distintos.
- `reviewedOn` é igual a `scope.asOf`, a vigência não começa antes dele e
  `review.revision` é a revisão atual da base. Se ela mudou, repita o
  intercâmbio e revise o rascunho novo.
- Um rascunho pode trazer mais de duas referências, quando um registro citado
  tem origens próprias. Mantenha todas.
- A sincronização de uma fonte `stored` substitui todo o conteúdo dela. Envie
  juntos, sem alterações, os pareceres anteriores dessa fonte que continuam na
  base. Os omitidos saem da revisão atual.

As demais condições estão no
[parecer revisado](engenharia/parecer-conhecimento.md).

| `action` | Quando |
| --- | --- |
| `protect-regression` | Divergência confirmada e requisito sem proteção |
| `keep-protection` | Divergência confirmada e requisito já protegido |
| `review-expectation` | Divergência refutada |
| `repeat-review` | O parecer é de outra revisão, não cita diretamente a divergência e o registro atual da regra, ou a regra não está `linked` |
| `revise-requirement` | A regra ligada mudou |
| `create-requirement` | Regra ligada sem requisito na suíte |

O valor esperado nunca é sugerido. O autor o deriva da regra aprovada e edita
`requisitos.json` e a spec depois da revisão.

## Reutilizar em outras áreas

Depois de aplicado, o registro responde às consultas comuns da base. O texto
inclui o método e o caminho da operação, úteis também para quem planeja um
estudo de desempenho ou investiga outra área.

```sh
npm run --silent knowledge -- context ../qa-intercambio scope.json catalog.json plan "POST /reservas/{id}/cancelar"
npm run --silent knowledge -- context ../qa-intercambio scope.json catalog.json investigate "POST /reservas/{id}/cancelar"
```

## Limites

- A ferramenta não confirma a identidade de quem decide nem se a relação em
  `links` está certa.
- O filtro de dados sensíveis reconhece padrões comuns. Confira o texto antes de
  aplicar.
- Uma fonte revogada bloqueia novos intercâmbios com o mesmo prefixo enquanto
  estiver no escopo. Se ela sair do escopo, a ferramenta não tem como vê-la.
- Fontes de intercâmbios anteriores fora do escopo também não são vistas, e suas
  propostas voltam como `new`.
- Uma divergência que some e volta na mesma versão do produto e revisão da regra
  aparece como `known`, porque o registro original ainda está na base. Se a
  correção também foi registrada, ela passa a constar em `outdated`.
- A descrição da regra fica na suíte. Já os rótulos de condição, etapa,
  operação, alvo, campo e casos são exportados: não escreva valores neles.
  Registros publicados antes dessa mudança mantêm o texto que tinham.
- O catálogo aceita até 80 fontes por entrega. Retire as que ficaram para trás.
- Os testes usam só dados sintéticos. O ganho em bases reais não foi medido.
