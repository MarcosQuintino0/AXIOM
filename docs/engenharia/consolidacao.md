# Como evoluir o QA Intelligence com agentes

Este guia orienta decisões de manutenção. Os [padrões](padroes.md), os
[controles](controles.md) e a [política de integração](../governanca/qualidade.md)
definem as regras. Os [balanços](../planos-futuros/balanco.md) são registros de
revisões passadas. Confira o SHA antes de citar um número como atual.

## Escolha o contexto mínimo para a tarefa

Leia a linha da tarefa e o contrato do consumidor antes de editar. Preserve a
interface pública quando extrair detalhes internos. Use os geradores apenas
quando faltar uma capacidade equivalente no [catálogo](ferramentas.md).

| Alteração | Comece por | Evidência que decide |
| --- | --- | --- |
| Criar ou melhorar uma skill | [Geradores](geradores.md), perfil e exemplos da skill mais próxima | Pedido correto, encaminhamento negativo e tarefa funcional em laboratório |
| Ferramenta ou integração | [Catálogo](ferramentas.md) e adaptador em `src/tools/` | Entrada válida, inválida, indisponibilidade e resultado visto pela skill |
| Comando | [Arquitetura](arquitetura.md) e [CLI](referencia-cli.md) | Chamada real, erro, saída e compatibilidade da distribuição |
| Estrutura persistida | [Estado](../../src/core/session/state.ts) e gravador responsável | Sessão antiga, leitura após gravação, erro por campo e conservação dos bytes |
| Regra de planejamento | [Planejamento](../../src/modules/planning.ts) e [contrato](../../src/contracts/planning.ts) | Limite inferior, igualdade, excesso, retomada e efeitos no orçamento |
| Fronteira de módulo | [Mapa](mapa-dependencias.md), importadores e contrato | Exemplo permitido e import proibido. Registre o motivo da decisão |
| Correção | Teste de regressão na pasta da capacidade | Falha observada antes, êxito após a mudança e controle válido |
| Controle da CI | [Requisitos mínimos](../../quality/minimum.json) e [política](../../scripts/gates/policy.ts) | Resultado válido e casos de omissão, enfraquecimento e dados incompletos |
| Relatório | Gerador e teste em `tests/browser/` | Estado vazio, falha, sucesso e navegação offline nos dois tamanhos |

## Onde termina uma responsabilidade

- Planejamento prioriza riscos e calcula saldo. A sessão valida registros
  compartilhados. O executor confere cada ação no momento de executá-la.
- Investigação executa e registra. A revisão de cobertura classifica lacunas
  sem elevar observações a defeitos. Comparação exige condições equivalentes.
- Evidências preservam a origem. Relatórios apresentam a decisão. Um novo
  formato visual deve consumir os dados verificados, sem recalcular a regra.
- Quando um detalhe tiver um único dono, use a pasta `internal/` desse
  pacote. Se houver dois consumidores legítimos, defina a operação pública
  mínima. O [controle de arquitetura](mapa-dependencias.md) rejeita acesso
  externo ao detalhe. Evite criar uma camada para antecipar reuso hipotético.

## Compatibilidade da sessão

A versão 1 aceita a ausência de `schema` em sessões antigas. Um campo opcional
ausente difere de um campo presente com formato inválido. As coleções têm
validação de estrutura ao reabrir, e detalhes funcionais ficam com o comando
responsável. Consumo cumulativo tem uma amostra por agente, inteiros seguros,
cache limitado à entrada e data válida. Uma mudança incompatível exige
versão nova, leitor explícito para dados antigos ou erro compreensível e
preservação dos originais. Teste a leitura em uma cópia sintética.

## Como revisar a política

`npm run lint:policy` compara os perfis efetivos, as opções de TypeScript,
os limites de cobertura e regras de lint em arquivos representativos com os
mínimos locais e os da base Git. A primeira adoção usa os mínimos locais.
A CI fornece `QA_BASE_SHA` e chama o verificador também fora do script npm.
Execute a verificação após preparar os arquivos novos no Git.

Abra `artifacts/engineering/policy.json`. O campo `review` lista arquivos
sensíveis à qualidade que foram alterados. Verifique o diff completo de
workflows, exclusões, comandos, testes e validadores. A presença de trechos
de um comando ou de regras em uma amostra de arquivos não comprova equivalência
semântica. Uma mudança no próprio verificador requer revisão independente e
um contraexemplo que falhe. A proteção da branch no servidor é uma decisão
administrativa separada.

## Memória das regressões

| Falha observada | Proteção permanente |
| --- | --- |
| Consumo inválido retornava saldo não numérico ou falhava durante a soma | [Sessão e orçamento](../../tests/unit/session-budget.test.ts) |
| Uma constante podia substituir o valor observado sem mudar a asserção | [Integridade](../../tests/contracts/guard-integrity.test.ts) |
| Retirar um comando da lista esperada podia manter a aprovação | [Requisitos mínimos](../../tests/contracts/protection.test.ts) |
| Um papel inválido no navegador podia resultar em contagem zero | [Entrada do navegador](../../tests/unit/runtime-maintenance.test.ts) |
| Uma atualização interrompida podia preservar a aprovação anterior | [Painel](../../tests/browser/unified-dashboard.test.ts) |

Registre aqui ou no documento da capacidade o sintoma, o comportamento
preservado e o teste responsável. Reutilize o teste existente quando possível.
