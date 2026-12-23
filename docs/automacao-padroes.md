# Padrões de automação

A checagem estática lê specs de tela Playwright ou Cypress e specs de API
Playwright. Use Node.js 24 e faça a instalação completa do QA Intelligence com
`npm ci`. O analisador usa o TypeScript dessa instalação. A leitura dispensa
as dependências da suíte analisada, navegador, servidor e instalação do
produto.

```sh
qa automation standards check --project ./loja-web
qa automation standards check --project ./suite-existente --profile cypress
qa automation standards check --project ./api-existente --profile api --spec-root automacao/specs
```

O marcador do gerador informa o perfil e a pasta padrão `tests/`. Para suítes
existentes, informe `--profile`. O padrão é `tests/` para Playwright e API e
`cypress/e2e/` para Cypress. Se necessário, selecione a pasta de specs com
`--spec-root`, um caminho relativo à raiz da suíte autorizada. A checagem
recusa caminhos por links. Entradas vinculadas dentro do inventário ficam
registradas como bloqueios. Arquivos com sufixo de outro executor ou cópias de specs com extensão
extra na mesma pasta geram QA-01. Separe suites por raiz. A checagem
aponta uma raiz explícita inexistente sem procurar arquivos fora do escopo.
Configurações, scripts, testes e imports da suíte
são tratados como texto.

## Caderno da equipe

As 30 regras se dividem em 15 bloqueios, 12 revisões e 3 avisos. Um
bloqueio impede avançar na etapa indicada. Revisão exige parecer com
evidência sobre a intenção do teste. Aviso pede análise do contexto.
A ausência de um achado no lint não equivale à aprovação das três classes.

### Bloqueios

| Regra | Condição para prosseguir | Onde conferir |
| --- | --- | --- |
| QA-01 | Caminho do domínio e arquivo compatíveis com o executor | standards |
| QA-02 | Cabeçalho com escopo, limite, regra e identificação da suíte | standards |
| QA-04 | Título identificável e ID exclusivo | standards |
| QA-07 | Fonte vigente, independente e com parecer, sem contradição conhecida | decide e generate |
| QA-10 | Ausência de autoigualdade ou de comparação trivial reconhecida | standards |
| QA-13 | Inventário de testes executável sem foco acidental | standards e audit |
| QA-14 | Exclusão conciliada com dispensa válida e resultado do executor | audit |
| QA-19 | Fontes e documentos previstos conferem com o inventário | standards e audit |
| QA-20 | Projeto, ambiente, perfil, versões e componentes correspondem à execução | audit, link e gate |
| QA-22 | Comandos anunciados no projeto existem | standards e audit |
| QA-23 | Cada tentativa do plano tem uma única correspondência | audit e doctor |
| QA-25 | Sintaxe e controles do projeto atestados por resultados e artefatos | standards e audit |
| QA-26 | A comparação no alvo correto foi executada e revisada | doctor, link e gate com revisão |
| QA-27 | Nenhuma instabilidade ou omissão no escopo obrigatório | audit e gate |
| QA-29 | Dispensa permitida, justificada, com responsável e prazo | audit |

O [protocolo de avaliação](automacao-criterios.md) usa esses 15 IDs em M07.
Confira o [contrato de auditoria](automacao-auditoria.md) para os controles
que exigem planos e saídas do executor. A checagem de fonte verifica os
fatos declarados. A autenticidade e a aplicação ao caso exigem revisão.

### Revisões e avisos

| Regra | Pergunta de revisão |
| --- | --- |
| QA-03 | O nome do grupo identifica a responsabilidade do módulo? |
| QA-05 | O título de cada `it` ou `test` explica a condição e o efeito observável? |
| QA-06 | Os comentários justificam escolhas relevantes sem repetir comandos? |
| QA-08 | Uma fonte independente sustenta a expectativa para esses dados e condições? |
| QA-09 | O teste tem um efeito central e separa pré-requisitos da prova? |
| QA-11 | O esperado evita copiar o observado, recalcular pelo código do produto ou aceitar um intervalo permissivo? |
| QA-12 | O teste falha pela comparação prevista em um contraste válido? |
| QA-16 | O teste aguarda um sinal relevante e lê o valor no componente ou recurso correto? |
| QA-17 | Os dados são isolados inclusive sob concorrência e mudança de ordem? |
| QA-21 | Outro QA consegue preparar a suíte e reproduzir a falha só com o README? |
| QA-24 | Ao mudar o esperado, quem confirmou a revisão da regra e seus efeitos? |
| QA-28 | O recorte cobre os limites e riscos ou explicita por que ficam fora? |

Os avisos são QA-15 para esperas fixas, QA-18 para abstrações que dificultam
a leitura ou repetem código e QA-30 para orçamento e volume de evidências.
Registre a decisão mesmo se mantiver a construção. QA-18 e QA-30 dependem
da inspeção da equipe.

**Exemplo de QA-05.** Troque `it('funciona')` por
`it('Restaura os 12 créditos após cancelar a reserva paga [SALDO-04]')`.
A automação confere a estrutura do título. O revisor compara a frase com a
asserção da spec e com a regra para conferir se o título diz a verdade.

## Suítes de API

Idioma, pastas, apoios, documentos da suíte e o que fica para revisão humana
estão no [guia de autoria de API](automacao-api-autoria.md). A checagem não
julga nomes, clareza do título nem utilidade dos comentários.

## Casos parametrizados

Use um teste por intenção. Cada variação vira um caso com ID e resultado
próprios. Um laço dentro de um único teste para na primeira falha e esconde as
demais variações.

```ts
// tests/precos/dados/arredondamento.dados.ts
export const arredondamentos = [
  { titulo: 'Total de 10,005 sobe para 10,01 [P-04-MEIO]', valor: '10.005' },
] as const

// tests/precos/arredondar.spec.ts
import { arredondamentos } from './dados/arredondamento.dados.ts'

for (const cenario of arredondamentos) {
  test(cenario.titulo, async ({ request }) => {})
}
```

A checagem lê a lista sem executar nem importar o módulo. Ela aceita:

- import nomeado relativo, com ou sem alias, de
  `<pasta de specs>/<domínio>/dados/<nome>.dados.ts`, ou `const` literal na
  própria spec;
- `as const`, `satisfies` e anotação de tipo;
- `for (const item of lista)` no arquivo ou em `describe`, só com registros de
  casos no corpo;
- título em `item.titulo`, em `const { titulo } of lista` ou em template com
  propriedades literais do item, como `${item.nome} [${item.id}]`.

Lista calculada, `let`, mutação, alias, spread, `forEach`, `filter`, condição,
import default ou reexport não são expandidos. Os casos não entram no
inventário e o achado explica como corrigir. A análise não enxerga mutação
feita por um terceiro módulo que também importe a lista. Os itens precisam ser
objetos. O `file` do caso é a spec, e `data` aponta o item.

## Isolamento

Cada teste deve criar o que usa. Estado que passa de um teste a outro faz o
resultado depender da ordem. Os achados abaixo pedem revisão e nunca bloqueiam.

| Código | Gravidade | O que indica |
| --- | --- | --- |
| `unproven-case-list` | revisão | A lista não pode ser provada pela leitura. |
| `unsupported-case-loop` | revisão | Forma do laço não reconhecida. |
| `case-data-property` | revisão | Item sem a propriedade literal do título, ou com spread. |
| `invalid-case-data-syntax` | bloqueio | Erro de sintaxe no arquivo de dados. |
| `empty-case-list` | bloqueio | A lista vazia não registra casos. |
| `grouped-variations` | revisão | Um teste percorre variações, requisita e compara cada uma. |
| `shared-state` | revisão | Valor escrito por um teste ou `beforeAll` é lido em outro. |
| `serial-suite` | revisão | Modo serial. Registre o motivo da sequência. |

`dynamic-title` continua valendo para os demais títulos não literais. As
regras de isolamento são heurísticas. `grouped-variations` ignora `test.step`,
laços com `break` ou `return`, listas lidas de respostas e laços que só
confirmam sucesso (2xx), portanto variações válidas com 2xx passam sem aviso.
Funções auxiliares não são seguidas. `shared-state` olha apenas a própria spec
e pode apontar um `beforeAll` de leitura, que vale registrar.

## Diagnósticos

| Regra | Condição verificada |
| --- | --- |
| QA-01 | No diretório escolhido, use `<domínio>/<comportamento>.spec.ts` ou `.cy.ts`. Em suíte existente são aceitas extensões equivalentes de JavaScript e TypeScript. |
| QA-02 | Informações de escopo, limite e referência da regra no comentário inicial. Casos reconhecidos devem estar em uma suíte nomeada. Cabeçalhos em prosa e nomes dinâmicos pedem revisão. |
| QA-04 | Título literal com descrição e sufixo `[ID]`. IDs ignoram maiúsculas e minúsculas e são únicos no inventário. Títulos repetidos são verificados na mesma suíte e no mesmo arquivo. |
| QA-10 | Igualdades diretas de um identificador com ele mesmo ou do mesmo valor literal. Promessas descartadas em expressões diretas de matchers assíncronos conhecidos do Playwright, incluindo `expect.poll`. |
| QA-13 | Bloqueia foco como `test.only` e `it.only`, inventário vazio e specs sem declarações ou chamadas de registro, inclusive grupos vazios. Chamadas personalizadas e importações por efeito colateral exigem conferir a descoberta no executor. Os mesmos controles valem para o `test` de fixture local reconhecida. |
| QA-14 | Chamadas de exclusão como `test.fixme` e `it.skip` pedem conciliação com o escopo obrigatório e as exceções vigentes. |
| QA-15 | Aviso para espera fixa em `page.waitForTimeout` da fixture Playwright e `cy.wait` com número literal. Esperas Cypress por alias continuam válidas. |
| QA-19 | Links e arquivos de spec que ficaram ilegíveis tornam o inventário incompleto. Documentos de trabalho de agentes na raiz ou em `docs/`, como `docs/revisoes/analise-a-v1.md`, são apontados como `agent-working-document`. Bloqueiam suíte gerada com `src/suporte` e pedem revisão nas demais. O nome segue `<tipo>-<letra de a a d>-v<número>.md`. O mesmo vale para `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules` e `.windsurfrules` na raiz e para as pastas `.claude`, `.cursor`, `prompts`, `pareceres` e `ensaios` (as três últimas também em `docs/`). `docs/` com links ou pastas fundas demais pede conferência manual. |
| QA-21 e QA-22 | Ausência ou ilegibilidade de `README.md` pede revisão. Scripts npm documentados em exemplos de comando precisam existir em `package.json`. |
| QA-25 | Uma spec com erro sintático fica bloqueada. Tipos e configuração do executor dependem da validação do próprio projeto. |

O cabeçalho estruturado aceita `Scope` ou `Escopo`, `Limit` ou `Limite` e
`Rule` ou `Regra` ou `Source` ou `Fonte`. A checagem verifica o preenchimento.
A vigência da fonte e a independência do esperado seguem para revisão. O ID
começa com uma letra ou número ASCII. Pode usar letras, números, ponto,
sublinhado, dois-pontos e hífen. Exemplos de título vazio ou com placeholder
exato incluem `" "` e `"TODO [FRETE-01]"`.

A análise reconhece imports diretos de `@playwright/test` e `playwright/test`,
inclusive aliases, e os nomes globais convencionais do Cypress. Também
reconhece um `export const test = captura.extend<...>(...)` de um módulo local
que a spec importa diretamente, por caminho relativo terminado em `.ts`, dentro
da suíte. A leitura segue um nível e não executa o módulo. Outras fixtures
locais, wrappers, expressões calculadas e cenários parametrizados fora das
formas descritas abaixo exigem conciliação com o inventário do executor. A checagem de esperas e asserções cobre as formas documentadas dentro das
specs inventariadas. A fila de comandos Cypress segue a semântica do
executor.

Abra `findings` para ver a regra, a gravidade e as coordenadas quando
disponíveis. `blocked` indica bloqueios objetivos encontrados. `review-pending`
indica que os controles estáticos terminaram sem bloqueio e ainda existe
revisão pendente. `staticChecksPassed` informa só o resultado dos controles
executados. `pendingReviews` registra as verificações que dependem de
leitura da regra, inventário do executor, execução e evidência. A saída
JSON pode ser usada em controles de qualidade junto dos resultados de
[diagnóstico](automacao-diagnostico.md) e da [decisão de entrega](automacao.md).
