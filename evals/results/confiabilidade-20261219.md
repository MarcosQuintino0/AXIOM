# EXP-0011 · Confiabilidade da prova

[Plano](../experiments/EXP-0011.md) · [Referência](../baselines/confiabilidade-20261219.md) · [Guia](../../docs/engenharia/avaliadores.md)

O primeiro extrator da fase recusou 13 respostas válidas na raiz. O ajuste reconciliou os 16 registros sem alterar respostas ou tokens. No replay de EXP-0010, a contagem antiga de A, B, C e D foi 0, 3, 3 e 2. A leitura corrigida devolveu 0, 3, 3 e 4 com 54.787, 63.826, 82.696 e 88.353 tokens. Contra B foram três perdas de A, empate de C e um ganho de D. Esse resultado não reabre a decisão anterior. Seis lotes inválidos foram bloqueados e cinco injeções isoladas foram localizadas. O painel aceitou 128 registros antigos e 72 da fase. A segunda importação de cada conjunto não adicionou registros.

## Investigation

Sonnet 5.5 com esforço alto solicitado, ponte limitada a três operações, duas chamadas por sessão. Seis defeitos sintéticos distintos e seis controles por modo, mesmos alvos em todos os modos. Incluímos todos os controles no custo. Os registros de ação, entidade, instante e valores foram conferidos por uma segunda implementação sobre 137 sequências. A reexecução usou o mesmo simulador.

| Modo | Encontrados | Controles com alerta | Tokens | Tokens por defeito | Mediana |
| --- | --- | --- | --- | --- | --- |
| Livre | 6/6 | 0/6 | 98.142 | 16.357 | 11,48 s |
| Reprodução orientada | 6/6 | 0/6 | 99.438 | 16.573 | 11,86 s |
| Chamado | 6/6 | 0/6 | 99.908 | 16.651 | 13,61 s |
| Regressão | 6/6 | 0/6 | 100.290 | 16.715 | 12,41 s |

Nenhum crítico perdido ou relato refutado nos 24 relatos. Nenhuma causa interna comprovada. O operador escolheu ações e interpretou leituras com relógio lógico e regras explícitas. O efeito teto impede distinguir estratégias. Não há estimativa de descoberta livre em outro sistema.

## Automation e integração

Cypress 15.21.1 com Electron e Playwright 1.66.0 com Chromium executaram 15 casos cada. Em ambos, a asserção de efeito falhou no botão inoperante e passou na correção e no controle. O teste só visual aceitou o defeito. A falha de preparo foi distinguida. As dez repetições passaram em cada ferramenta. Isso não completa as amostras de M02 a M05 nem comprova geração autônoma.

Na sequência válida, retirada, restaurada e outra entrega, seis sessões avaliáveis preservaram o achado original e indicaram detecção apenas na primeira e terceira consultas. Quatro sessões usaram ponte e duas usaram leitura nativa de arquivos pelo Claude. As duas sessões nativas adicionais no Codex não iniciaram a leitura. As oito tentativas consumiram 417.554 tokens, incluindo as falhas. Os clientes recomendaram repetir nos estados sem prova, sem executar. As consultas foram agrupadas e houve referência explícita à origem. Não estimamos a frequência do incidente anterior. A comparação seletiva ficou inconclusiva.

A memória foi ensaiada com e sem fonte em seis contextos. A revisão invalidou o contraste inicial por reutilizar a confirmação. Repetimos com duas políticas sintéticas isoladas, cada uma com fonte e confirmação próprias para a mesma leitura. Esse contraste é contrafactual. No ensaio principal, a outra regra ficou como proposta. Com validade e isolamento são oito contextos, com e sem memória em três turnos. A comparação usa cópias fixas e a retomada usa o estado persistido. A retirada e a restauração de cópia anterior não a reativaram. A leitura de cobertura foi repetida em três processos sem novo efeito. O piloto não mede benefício espontâneo da memória nem dos especialistas. Mantemos o padrão B e a reserva fechada. [Matriz](../../docs/engenharia/fase-2-3.md).
