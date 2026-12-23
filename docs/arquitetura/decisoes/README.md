# Decisões de arquitetura (ADRs)

Um ADR registra uma escolha duradoura e o motivo pelo qual ela foi feita. Antes de propor outra solução, procure a decisão vigente.

| Registro                                                                             | Pergunta                                                                                 |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| [0001 · Integração pelo agente](0001-integracao.md)                                  | Quem pode integrar e publicar?                                                           |
| [0002 · Entrega verificável](0002-entrega.md)                                        | Como saber se o trabalho saiu do worktree?                                               |
| [0003 · Identidade de uma entrega](0003-versoes.md)                                  | Como separar código em desenvolvimento e versão publicada?                               |
| [0004 · Memória por produto](0004-conhecimento.md)                                   | Onde guardar uma regra e como reutilizá-la?                                              |
| [0005 · Worktrees temporários](0005-worktrees.md)                                    | Quando remover a pasta de trabalho?                                                      |
| [0006 · Aprendizados e testes](0006-aprendizados.md)                                 | Como reaproveitar evidências e conferir ganhos de tempo?                                 |
| [0007 · Execução em paralelo](0007-paralelismo.md)                                   | Como distribuir o trabalho preservando a suíte integral?                                 |
| [0008 · Consulta de critério](0008-consulta-criterio.md)                             | Como conferir a regra e a prova de uma entrega sem publicar o mapa?                      |
| [0009 · Risco planejado](0009-risco-planejado.md)                                    | Como ligar duas missões ao mesmo critério sem copiar o plano?                            |
| [0010 · Índice de critérios](0010-indice-criterios.md)                               | Como localizar um critério sem guardar a aprovação ou a prova?                           |
| [0011 · Reteste verificável](0011-reteste-verificavel.md)                            | Como conferir a prova de uma correção antes de reutilizá-la?                             |
| [0012 · Ensaio de recuperação](0012-ensaio-recuperacao.md)                           | Como conferir uma cópia sem recuperar permissões antigas?                                |
| [0013 · Origem da prova](0013-origem-da-prova.md)                                    | Como distinguir a prova da interface da prova do servidor na mesma missão?               |
| [0014 · Resumo de limpeza](0014-resumo-limpeza.md)                                   | Até quando compartilhar o resultado sem expor o diário privado?                          |
| [0015 · Texto do risco](0015-texto-risco.md)                                         | Como impedir que um risco perca parte da justificativa no registro?                      |
| [0016 · Pré-requisitos da equipe](0016-pre-requisitos.md)                            | Quando reservar uma tarefa que depende de outra verificação?                             |
| [0017 · Efeito no reteste](0017-efeito-reteste.md)                                   | Como distinguir uma alteração comprovada de um valor que já existia?                     |
| [0018 · Comparações de acertos](0018-medicao.md)                                     | Quando uma conclusão contradiz os registros medidos?                                     |
| [0019 · Contabilização das regressões](0019-saldo-regressoes.md)                     | Quais achados entraram na execução e onde ela parou?                                     |
| [0020 · Integridade da origem das regras](0020-integridade-acervo.md)                | Como conferir se a prova da regra permanece intacta?                                     |
| [0021 · Alcance da revisão atestada](0021-revisao-atestada.md)                       | Como distinguir uma declaração de uma sessão de revisão comprovada?                      |
| [0022 · Consulta sem índice](0022-consulta-sem-indice.md)                            | Como consultar um catálogo permitido se o índice desapareceu?                            |
| [0023 · Continuidade das revisões](0023-continuidade-revisoes.md)                    | Como evitar que restaurar só o histórico recupere uma confirmação retirada?              |
| [0024 · Resumo de engenharia sem conteúdo das notas](0024-resumo-engenharia.md)      | Quais dados podem sair da consulta de aprendizados?                                      |
| [0025 · Perfil local por produto](0025-perfil-produto.md)                            | Como encadear tarefas e registrar observações entre missões?                             |
| [0026 · Perfis portáteis de skills](0026-perfis-portateis.md)                        | Como distribuir as skills por perfil sem conceder privilégios?                           |
| [0027 · Capacidades declaradas na entrada por produto](0027-capacidades-produto.md)  | Como preparar as etapas e retomar uma missão?                                            |
| [0028 · Chamados locais no acervo](0028-chamados-locais.md)                          | Como receber revisões de chamados sem confirmar propostas?                               |
| [0029 · Tentativas importadas de CI](0029-tentativas-ci.md)                          | Como normalizar tentativas de uma execução local?                                        |
| [0030 · Ciclo de cobertura revalidado por SHA](0030-ciclo-cobertura.md)              | Como provar a cobertura de uma regressão entre entregas?                                 |
| [0031 · Recomendações por evento e ensaio de autonomia](0031-eventos-autonomia.md)   | Como limitar recomendações e simulações locais?                                          |
| [0033 · Adaptadores locais](0033-adaptadores.md)                                     | Como guardar propostas e tentativas sem perder a origem?                                 |
| [0034 · Consulta local explícita](0034-consulta-local.md)                            | Como consultar evidências sem inferir uma ordem de execução?                             |
| [0035 · Índice de capacidades](0035-capacidades.md)                                  | Como declarar operações sem duplicar o catálogo no coordenador?                          |
| [0036 · Histórico de missão](0036-historico.md)                                      | Como comparar missões e preservar tentativas?                                            |
| [0037 · Rastreio opcional da consulta local](0037-rastreio-consulta-local.md)        | Como identificar as fontes efetivamente consultadas?                                     |
| [0038 · Fontes separadas para skills de uso e internas](0038-fontes-separadas.md)    | Como instalar perfis sem reescrever orientações?                                         |
| [0039 · Prévia de objetivos](0039-objetivos.md)                                      | Por que preservar a entrada instalada?                                                   |
| [0040 · Memória local de produto](0040-memoria.md)                                   | Quando uma confirmação pode orientar a próxima missão?                                   |
| [0041 · Comprovar o efeito sem inventar a causa](0041-efeito.md)                     | Como demonstrar o efeito de uma ação?                                                    |
| [0042 · Detecção demonstrada sobre o ciclo de cobertura](0042-deteccao.md)           | Quando um teste demonstrou detecção?                                                     |
| [0043 · Releitura na coordenação](0043-releitura.md)                                 | Adotar a candidata com releitura obrigatória?                                            |
| [0044 · Auditoria de missões](0044-auditoria.md)                                     | Como separar extração, avaliação e comparação?                                           |
| [0045 · Prontidão do cliente](0045-prontidao.md)                                     | Como evitar repetir uma sondagem técnica que falhou?                                     |
| [0046 · Conferência de eventos](0046-eventos.md)                                     | Como conferir chamadas sem duplicar custos?                                              |
| [0048 · Contexto](0048-contexto.md)                                                  | Como separar elegibilidade, entrega e despacho em engenharia?                            |
| [0049 · Órbita](0049-orbita.md)                                                      | Como distinguir metas propostas de resultados de laboratório?                            |
| [0054 · Valor da investigação](0054-valor-investigacao.md)                           | Como medir dez entregas sem compensar perdas de qualidade com economia?                  |
| [0066 · Cópia descartável](0066-copia-descartavel.md)                                | Como medir uma melhoria de performance sem alterar o produto original?                   |
| [0064 · Mapa e manutenção da automação de API](0064-manutencao-suite-api.md)         | Como mudar uma suíte sem perder prova e mostrar o que falta em cada operação?            |
| [0065 · Evidência, custo e conhecimento da suíte](0065-evidencia-automacao.md)       | Como comparar execuções e reutilizar resultados sem transformar uma observação em regra? |
| [0063 · Esperados independentes](0063-esperados-independentes.md)                    | Como impedir que um teste copie a resposta do produto ou enfraqueça para ficar verde?    |
| [0062 · Suítes de API em português](0062-suites-api-portugues.md)                    | Como adotar português e o catálogo de regras sem quebrar suítes existentes?              |
| [0061 · Promoção observada](0061-promocao-observada.md)                              | Como avaliar uma suíte gerada sem mudar os gates?                                        |
| [0060 · Leitura conjunta](0060-leitura-conjunta.md)                                  | Como obter fontes curtas em uma chamada e preservar os limites de leitura?               |
| [0059 · Conexão local e medição por operação](0059-cliente-investigacao.md)          | Como uma IA usa o processo da missão e como medir o reuso?                               |
| [0058 · Canais de investigação](0058-canais-investigacao.md)                         | O que pode ser reutilizado entre consultas ou roteiros de uma missão?                    |
| [0057 · Objetivo permanente da investigação](0057-objetivo-investigacao.md)          | Como manter a qualidade ao aprender entre chamados e reduzir o trabalho do QA?           |
| [0056 · Leitura de contexto e diferenças entre passos](0056-contexto-verificavel.md) | Como reduzir releitura e manter a evidência acessível?                                   |
| [0055 · Consulta sequencial e intenção de busca](0055-consulta-sequencial.md)        | Como reutilizar o processo sem reutilizar permissões ou resultados?                      |
| [0053 · Consulta literal](0053-consulta-literal.md)                                  | Quando uma busca permite concluir ausência de uma chave?                                 |
| [0052 · Consulta após o plano](0052-continuidade.md)                                 | Quando uma experiência anterior deve ser reconferida?                                    |
| [0051 · Recepção](0051-recepcao.md)                                                  | Como distinguir solicitação, entrega e aplicação em um fluxo?                            |
| [0050 · Diagnóstico](0050-diagnostico.md)                                            | Como separar a ativação da prova de um efeito tardio?                                    |
| [0047 · Reconciliação da série](0047-reconciliacao.md)                               | Como detectar a perda de anexos ou do final de uma tentativa?                            |

## Quando escrever

Registre uma decisão que muda limites entre módulos, contrato público, persistência, autorização, publicação ou um padrão compartilhado difícil de reverter. Por exemplo, trocar a origem das regras de negócio merece ADR. Corrigir uma mensagem, adicionar um caso de teste ou seguir um padrão existente cabe no PR. Uma hipótese em avaliação continua em [experimentos](../../governanca/experimentos.md).

## Como escrever sem abrir outra fila de revisão

1. Use o próximo número livre no diretório, com quatro dígitos, e um nome curto em minúsculas. Antes do merge, confira colisões e renumere somente o registro ainda em revisão.
2. Copie o modelo abaixo para o novo arquivo, inclua o link na tabela e cite-o no PR da mudança. O mesmo revisor confere o código e a decisão. O merge torna efetivo o estado proposto no diff.
3. Para trocar uma decisão aceita, escreva outra. Marque a anterior como `Substituída` e ligue as duas nas duas direções. Preserve o motivo original. Estados válidos são `Proposta`, `Aceita`, `Rejeitada` e `Substituída`. A data identifica a decisão. Acompanhe as revisões pelo Git.

## Modelo para copiar

```md
# 0008 · Título da escolha

Estado · Proposta · AAAA-MM-DD

## Contexto

Qual problema apareceu? Que alternativa foi considerada?

## Decisão

O que muda, em quais componentes e por quê?

## Consequências

Qual o benefício, o custo, a evidência de funcionamento e quando rever?
```
