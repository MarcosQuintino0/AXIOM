# Guia modular

Esta página reúne o mapa global do QA Intelligence, os limites de dependência
e o caminho para estender uma capacidade sem alterar o coordenador. O
[roteiro de extensão](../extensao.md) mostra o passo a passo e o
[ADR 0035](../../arquitetura/decisoes/0035-capacidades.md) registra a decisão.

## Os dois ambientes

O checkout de desenvolvimento contém o código, os testes e as declarações.
A área de QA privada contém missões, sessões, evidências e o acervo de cada
produto. O laboratório autorizado é o único alvo de execução. Nenhum dado da
área de QA volta para o checkout.

```mermaid
flowchart LR
  subgraph Dev["Checkout do QA Intelligence"]
    Code["src · runtime"] --- Gates["scripts · controles e medição"]
    Code --- Tests["tests · casos sintéticos"]
    Gates --> Index["quality/capabilities.json"]
  end
  subgraph QA["Área de QA privada"]
    Mission["missão e escopo"] --> Session[".qa · sessão e evidências"]
    Knowledge["acervo do produto"]
  end
  Code -->|lê e grava| Session
  Code -->|consulta| Knowledge
  Code -->|executa dentro da missão| Lab["Laboratório autorizado"]
```

## Nomes conceituais e diretórios

| Conceito | Diretório | Página |
| --- | --- | --- |
| Entrada e saída | `src/cli.ts`, `src/cli/`, `src/cli.mjs` | [CLI](cli.md) |
| Núcleo: limites, sessão e estado | `src/core/` | [Núcleo](nucleo.md) |
| Contratos compartilhados | `src/contracts/` | [Contratos](contratos.md) |
| Áreas de QA: métodos e regras | `src/modules/` | [Áreas](areas.md) |
| Coleta de evidências e fontes | `src/context/` | [Contexto](contexto.md) |
| Operações e adaptadores de execução | `src/tools/` | [Ferramentas](ferramentas.md) |
| Avaliação, controles e medição | `scripts/`, `tests/`, `evals/` | [Controles](../qualidade.md) |

## Limites de dependência

A fonte de verdade é `quality/architecture-policy.json`. O comando
`npm run lint:architecture` aplica a política a cada importação estática e
dinâmica e rejeita ciclos em tempo de execução.

```mermaid
flowchart TD
  cli --> modules
  modules --> context
  modules --> tools
  context --> core
  tools --> core
  core --> contracts
```

- Uma camada só importa as camadas listadas em `allows`. A CLI pode alcançar
  todas. Contratos não dependem de ninguém.
- O runtime em `src/` nunca importa `scripts/`, `tests/`, `evals/` ou
  `evaluation/`. A violação gera o código `evaluation`.
- Uma área consome o resultado público de outra pela entrada `index.ts`.
  Pastas `internal/` só servem ao próprio dono.
- Mudar `allows` exige registrar a decisão no documento indicado pela regra.
  O controle compara com a base do PR.

## Declarações de capacidade

Cada área que publica uma capacidade mantém `capability.json` na própria pasta
em `src/modules/`. O índice comum `quality/capabilities.json` é gerado a partir
dessas declarações e conferido pelo `lint:architecture`.

| Campo | Regra |
| --- | --- |
| `id` | Único, em kebab-case. |
| `version` | `MAJOR.MINOR.PATCH` da capacidade. |
| `purpose` | Finalidade em uma frase. |
| `inputs` e `outputs` | Entradas autorizadas e resultados, sem repetição. |
| `uses` | Camadas que a pasta importa. Precisam caber na regra de `modules`. |
| `dependsOn` | IDs de outras capacidades, sem ciclo e sem referência inválida. |
| `permissions` | `read-mission`, `read-knowledge`, `read-local-git`, `read-qa-area`, `write-qa-area` ou `run-lab-tests`. Declaração de intenção, nunca concessão. |
| `cost` | `low`, `medium` ou `high`. |

O dono é a pasta do arquivo, derivada pelo gerador. A declaração não executa
código e não altera o roteamento de `product`, que continua em
`src/modules/product/capabilities.ts`.

| Código | Causa | Correção |
| --- | --- | --- |
| `capability-invalid` | JSON ilegível, campo desconhecido ou valor fora da regra. | Corrija o campo citado. |
| `capability-duplicate` | Dois módulos com o mesmo `id`. | Renomeie a extensão nova. |
| `capability-reference` | `dependsOn` cita um ID inexistente. | Declare a dependência ou remova a referência. |
| `capability-cycle` | Dependências circulares entre capacidades. | Extraia o resultado comum para um contrato. |
| `capability-boundary` | `uses` cita uma camada proibida a `modules`. | Mova o código para a camada correta. |
| `capability-undeclared` | A pasta importa uma camada ausente de `uses`. | Declare a camada ou remova a importação. |
| `capability-index` | Índice desatualizado. | Rode `npm run architecture:index`. |
