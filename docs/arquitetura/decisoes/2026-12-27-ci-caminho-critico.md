# 2026-12-27-ci-caminho-critico · Caminho crítico da CI de PR

Estado · Aceita · 2026-12-27

## Contexto

A espera de um PR é a do Windows. Em cinco execuções completas da develop, entre ed2a9dfd e ec978c83, a soma dos testes ficou entre 2.564 e 3.298 s no Linux e entre 7.850 e 8.806 s no Windows. Antes de ed2a9dfd, o Windows somava de 2.200 a 2.600 s. Em ec978c83, os 68 arquivos com mais de 10 s e mais de três vezes mais lentos no Windows somaram 5.388 s, contra 405 s no Linux. Os demais somaram menos no Windows do que no Linux. O arquivo mais longo levou de 362 a 523 s, mais que a soma dividida pelos 28 processos das sete partes (280 a 314 s). Em três das cinco execuções, a parte mais longa terminou até 2 s depois desse único arquivo.

`tests/unit/axiom-missions-report-text.test.ts` levou 426 s na CI do Windows, 10 s na CI do Linux e 17,8 s sozinho em um computador com Windows. Dos 68 arquivos, 50 são dos módulos da AXIOM, que gravam bancos SQLite em pastas temporárias. O temporário padrão do executor Windows fica no disco `C:` e o checkout em `D:`. A causa provável é o custo de gravação nesse disco.

## Decisão

**Temporário no disco de trabalho.** A etapa que roda os testes no Windows define `TEMP` e `TMP` como `runner.temp`. Ela só é integrada se, na execução completa do próprio PR, que usa o workflow do PR, todos os testes passarem, a soma dos arquivos ficar abaixo de 6.000 s e o mais longo abaixo de 300 s. Caso contrário, as duas variáveis saem antes da integração.

Na primeira execução completa (52058569869), a soma foi de 5.218 s, contra 7.850 e 8.806 s nas duas anteriores, e o arquivo mais longo levou 180 s, contra 426 e 487 s. Os arquivos `axiom-*` caíram de 5.539 para 3.114 s e os demais ficaram iguais (2.085 e 2.088 s), comparando com o menor tempo anterior de cada um. Dos 57 arquivos que passavam de 30 s, 49 ficaram mais rápidos. Oito arquivos da suíte ficaram mais de 10 s e 30% mais lentos, o maior deles `axiom-inbox`, de 62 para 174 s. Uma execução não separa o efeito do disco da variação entre máquinas.

Essa execução reprovou dois testes. Um falhava também no Linux, por ordem de término no executor local. O outro terminou as verificações e falhou ao apagar a própria pasta temporária (`EPERM`), logo depois de um caso que interrompe um processo. A limpeza do projeto sintético passa a repetir a remoção por até 5,5 s e ainda falha se a pasta continuar presa. Não está comprovado que a troca de disco tenha causado essa falha. O resultado da execução seguinte fica no PR.

**Tempos atualizados.** A tabela vem da execução completa de c5876c36, a de soma mediana no Linux, com o comando existente. Calibrar com a última execução rendeu o mesmo que a mediana de várias.

**Divisão, número de partes e seleção não mudam.** O replay usou os tempos de cada execução e calibrou só com execuções anteriores. O modelo (fila exclusiva em série e as demais em quatro processos) errou a duração medida de cada parte em no máximo 4,5 s, em 335 partes.

| Candidata | Resultado simulado | Decisão |
| --- | --- | --- |
| Tabela atualizada, com as partes que ela pede | Espera média: Windows com seleção 403 → 345 s, Linux com seleção 105 → 96 s, Linux completo 199 → 176 s, Windows completo 562 → 587 s. Custo dos executores na seleção: 8% a mais no Windows e 14% no Linux | Adotada, por ser manutenção prevista |
| Número de partes próprio do Windows (8 na completa) | Windows completo 562 → 535 s com 9% a mais de custo. Na seleção, 10 s melhor que a tabela atualizada com 19% a mais | Rejeitada |
| Divisão que considera as duas filas | Linux completo 199 → 171 s. Windows com seleção 403 → 410 s | Rejeitada, ganho fora do caminho crítico |
| Mediana de várias execuções | Sem vantagem sobre a última | Rejeitada |
| Tirar `npm ci` da Cobertura ou compartilhar a compilação | A Cobertura lê o build e o `npm ci` leva 19 s. Fora do caminho crítico do Windows | Rejeitada |
| Tirar o registro de impacto da Estática | Menos de 2 s | Rejeitada |
| Evitar disparos repetidos | A concorrência já cancela em segundos. Sem o evento de rótulo, o Windows não começaria | Rejeitada |

## Consequências

Impacto PATCH no processo de desenvolvimento. Aprovação, cobertura, conferência dos manifestos e suíte completa de reserva continuam iguais. A lista de testes escolhidos é a mesma, pois o script de decisão não mudou. Alguns PRs ganham uma parte a mais, porque a tabela antiga não tinha os 14 testes mais novos e subestimava o trabalho.

Se o temporário mudar os tempos do Windows, atualize a tabela de novo após a primeira execução completa da develop. Se a lentidão continuar, o próximo passo é dividir os arquivos de teste longos ou reduzir as gravações que eles fazem, pois nenhuma divisão de partes fica abaixo do arquivo mais longo.
