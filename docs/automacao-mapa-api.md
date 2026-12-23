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

| Campo | Efeito quando presente | Sem ele |
| --- | --- | --- |
| `rules`, `requirements` | Regras, casos e provas exigidas | Obrigatórios |
| `operations` | Risco e famílias de teste | Famílias marcadas como não avaliadas |
| `inventory` | Operações encontradas nas fontes, inclusive sem regra | Só aparecem as citadas no pedido |
| `catalog` | Dados oficiais do mapa de produto | Aprovação e revisão não informadas |
| `evidence`, `current` | Execução avaliada | Nada conta como provado |
| `baseline`, `history`, `trials`, `contract`, `changedFiles` | Comparação, histórico, eficácia e fila | Seções vazias, com a explicação |

## O que cada fato significa

Os fatos aparecem separados em cada requisito. Um teste verde não vale como regra
aprovada.

| Fato | De onde vem |
| --- | --- |
| Aprovação da regra | Autoridade do critério oficial com o mesmo código e a mesma revisão da regra. Sem ele, "não informada". |
| Revisão do teste | "Revisado no mapa" quando esse critério tem vínculo creditado. |
| Execução | Resultado e fases de cada tentativa, com run, repetição e nova tentativa. |
| Prova do requisito | A comparação exigida foi confirmada em todas as tentativas planejadas. |
| Eficácia | O ensaio mostrou que a prova acusa o defeito fornecido. |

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

O início mostra a entrega, a situação, as contagens e "O que fazer agora". Abra
uma operação pela lista ou por uma célula da matriz e desça até regra, caso,
requisito e tentativa. Regras sem operação e requisitos com operação não
declarada ficam em "Fora de operação".

A página funciona sem internet e sem JavaScript. Cada situação tem símbolo e
texto, além da cor.

## Limites

- Operações são unidas por método e caminho. O nome do parâmetro de caminho não
  importa; prefixos ou caminhos diferentes permanecem separados.
- A ligação entre regra e critério oficial depende de o critério usar o código e
  a revisão da regra.
- Valores esperados e observados, identificadores de entidades e tokens não são
  escritos. Textos livres passam pela ocultação de segredos, que reconhece
  padrões conhecidos e não substitui o uso de dados sintéticos.
- O inventário é estático e pode não enxergar rotas montadas em execução.
