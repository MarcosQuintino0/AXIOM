# Padrões de engenharia

Use o [mapa da arquitetura](arquitetura.md) para localizar o módulo responsável. Para uma capacidade nova, siga o [guia modular](modulos/README.md) e o [roteiro de extensão](extensao.md). Estes padrões também valem para alterações geradas por agentes.

## Antes de alterar

1. Use Node 24, instale com `npm ci` e prepare o navegador com `npx playwright install chromium --only-shell`. A instalação compila a distribuição.
2. Identifique qual comportamento observável deve mudar e quais comandos, arquivos ou saídas precisam continuar compatíveis. Reproduza a falha ou escreva um exemplo que expresse o requisito.
3. Trabalhe no módulo responsável. Se duas capacidades compartilham uma regra, extraia uma função com contrato explícito e testes próprios. Evite acoplar a regra ao produto de exemplo.

## Código e contratos

- Escreva código, nomes, comentários, TSDoc, títulos de testes e novas mensagens técnicas em inglês. Escreva a documentação do projeto em português. Preserve textos localizados de relatórios, exemplos e mensagens que fazem parte de contratos existentes.
- Use TypeScript estrito e ESM. Nos imports relativos, indique a extensão `.js` que existirá na distribuição. Use `import type` para dependências que só existem durante a verificação de tipos.
- Defina entradas e saídas no limite de cada módulo. Prefira tipos de domínio, uniões discriminadas e `unknown` para conteúdo externo. Valide JSON, argumentos e respostas em execução. Um tipo genérico em `read<T>` serve para descrever dados e por si só não valida o arquivo.
- Mantenha `Mission` e `RunState` fechados em `src/core/types.ts`. Contratos usados por mais de uma camada ficam em `src/contracts/`. Evite ampliar interfaces a distância, adicionar índices genéricos ou aceitar dados externos com uma conversão de tipo sem verificação.
- Isole transformações determinísticas de navegador, arquivos, banco e processos. Componha funções pequenas com nomes que descrevam a regra. Dê nomes às condições complexas e limite o número de responsabilidades de cada arquivo.
- Documente contratos públicos e decisões difíceis em TSDoc. Inclua restrições, efeitos e condições de erro quando relevantes. Evite repetir o que o nome já explica. Ao encontrar uma violação, corrija a causa. A configuração inline está bloqueada. O arquivo `src/context/safety.ts` permite expressões regulares com caracteres de controle para validar caminhos e limpar evidências.
- Mantenha `dist/` fora do Git. O build recria essa pasta gerada. Guarde arquivos próprios fora dela e evite compilar durante uma execução da CLI. O adaptador `src/cli.mjs` preserva os comandos existentes. Arquivos de regressão gerados continuam em JavaScript ESM para rodar nos consumidores. Atualize o lockfile junto com as dependências.

Consulte os [limites e exemplos de correção](qualidade.md) antes de reorganizar um módulo. O controle de complexidade protege funções novas mesmo em arquivos antigos.

## Interface

Antes de criar ou alterar uma tela do painel AXIOM, siga o [design system](../design-system.md). Use os componentes e tokens de `src/modules/axiom/design/`. Se faltar uma peça, atualize o código e o documento no mesmo PR.

## Testes

| Objetivo | Onde começar | O que conferir |
| --- | --- | --- |
| Regra pura | `tests/unit/` | Valores exatos, limites, ausências e contraexemplos |
| Contrato da distribuição | `tests/contracts/` | Comandos públicos, códigos de saída, exportações e compatibilidade |
| Integração e navegador | `tests/integration/` e `tests/browser/` por capacidade | Resultado do usuário, persistência, evidência e falhas do ambiente |
| Ciclo completo | `npm run example` | Diagnóstico, reprodução, correção simulada, reteste e regressão |

Use `node:test`, `node:assert/strict` e dados sintéticos. Separe preparação, ação e verificação. Dê a cada caso um título que explique a regra. Crie recursos em pasta temporária e libere-os com `t.after` ou `finally`. Ao testar o navegador, espere uma condição observável. Para cada bug corrigido, inclua um caso que falhe pelo motivo esperado antes da correção.

Preserve os testes negativos. Registre falhas de infraestrutura separadamente. Antes de alterar um teste vermelho, compare sua intenção com o comportamento da versão de referência. Cobertura indica quais trechos rodaram e deve ser interpretada junto com a qualidade das verificações.

## Comandos de manutenção

| Comando | Quando usar |
| --- | --- |
| `npm run build` | Atualizar a distribuição após editar `src/`, inclusive os recursos do guia HTML |
| `npm run typecheck` | Conferir tipos do código, scripts, exemplo e testes |
| `npm run lint` e `npm run lint:docs` | Conferir regras de código e estrutura Markdown |
| `npm run quality` | Verificar tipos, lint, arquitetura, duplicação, formatação e Markdown |
| `npm run lint:architecture` | Verificar as dependências entre camadas e ciclos |
| `npm run lint:duplicates` | Detectar cópias em `src/` e `scripts/` |
| `npm run lint:prune` | Registrar reduções após simplificar funções antigas |
| `npm run format` | Aplicar o Prettier ao código e à configuração |
| `npm run validar:skills` | Conferir metadados das skills e links locais cobertos pelo validador |
| `npm run lab` | Dividir o servidor de laboratório entre sessões, pela [fila do laboratório](fila-laboratorio.md) |
| `npm test` | Recompilar e rodar a suíte completa, incluindo integração com Chromium |
| `npm run coverage` | Gerar relatório local em `coverage/index.html` |
| `npm run antes-de-enviar` | Conferir em poucos minutos antes do push, com pouca memória |
| `npm run check` | Rodar tipos, lint, formatação, documentação, skills e testes antes do PR |

Para rodar por grupo, use `npm run test:unit`, `npm run test:integration`, `npm run test:browser`, `npm run test:contracts`. Para rodar apenas um arquivo, compile e use `node --import tsx --test tests/unit/form-signals.test.ts`. Para decidir a integração, siga os [critérios de qualidade](../governanca/qualidade.md). Atualize os exemplos, o mapa e o histórico quando a mudança afetar quem usa ou mantém o projeto.
