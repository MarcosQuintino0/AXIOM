# Balanço de engenharia e das skills · 14/12/2026

**Decisão para a develop.** O programa de engenharia tem controles executáveis,
testes em dois sistemas e evidências revisadas. O painel separa o que foi medido
sobre os agentes do que foi medido sobre o software. A eficácia de descoberta
em produtos inéditos continua sem certificação.

## Como conferir em cinco minutos

1. No checkout de desenvolvimento, prepare o [ambiente](../engenharia/padroes.md).
   Rode `npm run skills:dashboard`. Abra `artifacts/observatory/index.html`.
2. Selecione **qa-explorar** e procure **Resposta de mesa**. A segunda rodada
   perdeu a explicação de como restaurar os dados do teste. A terceira recuperou
   o passo. Em **qa-reportar**, confira o ganho da segunda rodada. O placar total
   permaneceu 18/19 entre as duas primeiras versões.
3. Em **qa-investigar**, selecione a detecção por oportunidade. As duas barras
   com a mesma data comparam alternativas. A versão instalada encontrou 7/9,
   a proposta 6/9. A [rodada 50](../validacao-v9.md) registra que a orientação
   nova não chegou aos agentes. Esse ensaio não isola o efeito da mudança.
4. Abra **Engenharia** no painel. Para aprofundar um arquivo, gere o
   [mapa navegável](../engenharia/mapa-dependencias.md). O relatório de
   [controles](../engenharia/controles.md) identifica qual comando falhou.
   Os HTML são cópias locais e precisam ser gerados após atualizar o checkout.

## Antes e depois

O ponto de partida é o PR 5. As contagens de testes abaixo são da suíte em
cada sistema. Executar a mesma suíte no Windows e no Ubuntu não dobra a amostra.

| Integração na develop | Testes | Ocorrências estruturais | Principal evidência |
| --- | ---: | ---: | --- |
| [5](https://github.com/MarcosQuintino0/QA-inteligence/pull/5) | 207 | 202 | Limites fixos e inventário de 39 arquivos |
| [6](https://github.com/MarcosQuintino0/QA-inteligence/pull/6) | 236 | 171 | Painel e contratos das 19 skills |
| [7](https://github.com/MarcosQuintino0/QA-inteligence/pull/7) | 255 | 80 | Mapa de dependências e fronteiras |
| [8](https://github.com/MarcosQuintino0/QA-inteligence/pull/8) | 295 | 0 | Orçamento legado zerado e retomada de sessões |
| [9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9) | 331 | 0 | Controles, geradores, instalação e cobertura diferencial |
| [10](https://github.com/MarcosQuintino0/QA-inteligence/pull/10) | 359 | 0 | Catálogo, mutação, documentação e estabilidade |
| [11](https://github.com/MarcosQuintino0/QA-inteligence/pull/11) | 382 | 0 | Laboratório, orçamento e decisões por capacidade |
| [12](https://github.com/MarcosQuintino0/QA-inteligence/pull/12) | 414 | 0 | Evidência, visual, reprodução e priorização de arquivos |
| [13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13) | 471 | 0 | Conhecimento por produto, asserções, cobertura estrita e histórico |

O [inventário](../../evals/observatory/engineering.json) soma violações de
complexidade, profundidade, tamanho de função e tamanho de arquivo. O zero
vale para essas quatro famílias. A verificação local do PR 13 registrou **122 avisos** de manutenção.
A [revisão posterior](../engenharia/manutencao.md) tratou os quatro grupos.
Para consultar o estado da sua revisão, execute
`npm run inspect:maintainability`. Consulte o arquivo
`artifacts/engineering/maintenance.json` antes de alterar uma API.

| Aviso | Quantidade | Decisão de manutenção |
| --- | ---: | --- |
| Knip | 46 | Verificar consumidores, exports públicos e fachadas de compatibilidade antes de remover símbolos. |
| Mais de quatro parâmetros | 39 | Priorizar funções cujos argumentos podem ser trocados sem erro de tipo. |
| Complexidade cognitiva | 26 | Priorizar fluxos críticos com histórico de defeitos e pouca cobertura. |
| Conversões de tipo a revisar | 11 | Começar pelas entradas de JSON e da CLI. Exigir evidência de validação antes de confiar no tipo. |

Esses avisos pertencem à medição histórica do PR 13. A revisão do PR 15 zerou a contagem. O levantamento estático não determina quais
são defeitos. A decisão de integração preservou os limites existentes e as
verificações executáveis, inclusive as que impedem nova dívida estrutural.

Na [CI do PR 13](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/49221971019),
a cobertura global de `src/` foi de 93,75% das linhas e 89,64% dos ramos.
O mapa encontrou 171 arquivos, zero bloqueios e zero alertas de arquitetura.
Em uma conferência local no Chromium offline, as 19 skills exibiram as três
abas e os três pontos da série de mesa em larguras de 390 e 1.280 pixels,
sem rolagem horizontal da página ou solicitações externas.

## Que problemas os controles conseguem mostrar

| Pergunta | Resultado observado | Limite |
| --- | --- | --- |
| Uma mudança perdeu cobertura? | [PR 12](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/49220475702) com 91,98% das linhas e 90,29% dos ramos alterados. [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/49221971019) com 100% e 98,66%. | Os limites de 90% e 85% valem para mudanças mensuráveis em `src/`. Execução de uma linha não comprova uma boa asserção. |
| Os testes detectam erros introduzidos de propósito? | O [piloto](../../evals/results/mutacao.md) passou de 118 para 125 detecções em 126 mutações. A política crítica passou de 56/61 para 61/61. | Dois arquivos. O caso classificado como equivalente permanece no denominador. |
| Uma verificação ficou mais fraca? | Os [testes de integridade](../../tests/contracts/integrity.test.ts) distinguem remoção de `await`, alteração do modo de igualdade, movimentação e perda de uma asserção. | A análise sintática pede revisão das substituições. A equivalência funcional depende do revisor. |
| A evidência basta para a conclusão? | A [trilha](../engenharia/evidencia.md) preserva falhas técnicas e aponta a primeira lacuna. Os [testes visuais](../engenharia/regressao-visual.md) detectaram 18 mudanças simuladas em seis combinações de página e largura. | A trilha registra decisões observáveis. O teste visual verifica regiões selecionadas. |
| Alguém consegue seguir o guia? | [Um agente](../engenharia/reproducao-guias.md) acertou as quatro ações e o Chromium reproduziu 240 centavos diante de 220 esperados. | Um caso sintético. [Registro de leitura manual](../engenharia/leitura-manual.md) disponível. Nenhum leitor humano medido. |

O piloto de mutação foi repetido no SHA `1d9d97d` com as metas ativas em
29,094 segundos. O resultado se manteve em 125/126, sem erros ou timeout.
A [verificação de estabilidade](../engenharia/estabilidade.md) do PR 10 teve
uma falha intermitente no navegador durante o desenvolvimento. A causa ficou
em aberto. Após melhorar o diagnóstico, sem ampliar o tempo nem relaxar a
asserção, duas execuções consecutivas passaram com 359 testes cada.

## O que os resultados das skills permitem dizer

- As 19 skills possuem perfis, três exemplos por skill e 76 verificações de
  contrato aprovadas. No [exame de seleção](../../evals/results/roteamento-2026-12-14.md)
  houve 19/19 ativações e 19/19 encaminhamentos corretos.
- Nas [três rodadas de mesa](../../evals/results/mesa-skills.md), 18/19,
  18/19 e 19/19 respostas foram aceitas. Foram os mesmos casos de desenvolvimento.
  Os executores informaram 79, 87 e 68 segundos. Tokens e custo não foram medidos.
- O histórico de resultado funcional disponível no painel é de uma skill.
  As outras 18 têm dados de exercício e contrato. Para acrescentar um ponto,
  publique uma [medição revisada](../engenharia/observatorio.md) com a amostra,
  o método, a origem, o modelo, a versão, a data e a ordem quando aplicável.
- O [critério de descoberta](../criterios-excelencia.md) exige ao menos 100
  famílias de defeitos em cinco sistemas, dez controles e três investigações
  independentes por alvo. O ciclo atual não realizou essa campanha.

## Utilidade e custo das decisões

| Frente | O que manter | Custo ou lacuna a acompanhar |
| --- | --- | --- |
| [Arquitetura](arquitetura.md) | Ferramentas reutilizáveis, contratos neutros e banco local por organização e produto. O mapa revelou três sinais, resolvidos com a extração da estratégia da CLI e dos contratos. | Manter fontes, escopos, decisões arquiteturais e referências de versão. Só use exportações autorizadas. |
| [Aprendizado](aprendizado.md) | Na [busca híbrida](../../evals/results/consulta-hibrida.md), a recuperação entre os dois primeiros lugares subiu de 6/11 para 11/11 em oito perguntas. | O contexto passou de 2.852 para 5.420 caracteres. Em outras duas perguntas, ambos recuperaram 1/2 e o híbrido trouxe um item a mais sem utilidade. Preservar o modo lexical para comparar. |
| [Skills](skills.md) | O [catálogo](../engenharia/ferramentas.md) relaciona 61 ferramentas a 28 capacidades. O laboratório separa seleção, exercício dirigido e resultado. | Atualizar contratos, exemplos, fontes e controles negativos ao alterar o comportamento. A medição de custo requer dados reais de cada executor. |
| [Auditoria](auditoria.md) | Vínculos entre pedido, regra, execução, evidência e parecer permitem localizar falhas de preparação. | Revisar identidade dos participantes e conclusões. O registro de uma assinatura ou identificador não autentica uma pessoa. |

O [registro de entregas](excelencia.md) delimita o escopo concluído na develop.
A agenda periódica no GitHub depende da presença do fluxo na branch padrão.
A publicação na main permanece uma decisão separada.
