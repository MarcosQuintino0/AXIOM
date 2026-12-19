# Decisões por requisito na Fase 2.1

A [decisão de entrada](../arquitetura/decisoes/0039-objetivos.md) preserva o comportamento anterior. Veja o [estudo](../../evals/results/operacao-20261219.md) e os [critérios de excelência](../criterios-excelencia.md). Os itens de engenharia foram aferidos em Windows e revistos separadamente. A instalação é local. Resultados com artefatos sintéticos não autorizam uso automático em produtos.

## Como conferir

- 01 e 02 usam a [referência](../../evals/baselines/operacao-20261219.md) e o [protocolo](../../evals/experiments/EXP-0009.md).
- 03 segue a [medição operacional](medicao-operacional.md). Sete perdas injetadas foram atribuídas às sete etapas. Confira as tentativas e o critério da série antes de interpretar tendências.
- 04 e 11 seguem o [exercício de extensão](extensao.md). Um teste com lista fixa falhou ao incluir uma declaração. Após a correção, 208 contratos passaram com o exemplo instalado e o índice voltou ao hash original. O autor indicou os comandos sem receber orientação oral. A coordenação os executou.
- 05 e 06 seguem os [perfis](../perfis.md) e a [consulta local](../consulta-local.md). Os caminhos foram exatos em oito sessões finais de descoberta. No piloto, um cliente escolheu o guia em vez do manual. Os dois concluíram uma missão sintética por ponte com autorização posterior e retomada por prova.
- 07 e 12 têm [resultado negativo](../../evals/results/operacao-20261219.md). O código da candidata não acompanha este registro.
- 08 a 10 foram avaliados fora dos braços. A [memória](../memoria-local.md) recusa reativação por restauração ou empate. A [prova de efeito](../prova-efeito.md) exige releitura. A [detecção](../deteccao-demonstrada.md) retirou crédito na troca de entrega e na retirada da prova. O mesmo teste Playwright falhou pelo estado errado e passou após a correção. O controle relativo não bastou. Testamos também atraso, ausência, erro de preparo e nova tentativa. Cypress foi apenas uma amostra sintética.
- 13 preserva as decisões. Para reverter, desligue os módulos opcionais, restaure os perfis anteriores e reverta o PR afetado em outra branch. Preserve as provas privadas. Antes de nova avaliação, separe desenvolvimento e reserva.

## Matriz de alcance

| ID | Item | Decisão | Alcance e limite |
| --- | --- | --- | --- |
| R01 | 05 | Integrado | As instruções internas têm origem própria. Conferidas as fontes e a instalação. |
| R02 | 05 | Integrado | 21 manuais de uso e 5 internos. Os 3 restritos ficam à parte. |
| R03 | 05/03 | Pendente | O volume de uso não caiu. A economia de contexto não foi demonstrada. |
| R04 | 06/03 | Parcial | A consulta rastreia fontes. Bytes utilizados pelo consumidor não medem atenção. |
| R05 | 05/11 | Local | Instalação e reversão em quatro combinações, sem distribuição pública. |
| R06 | 05/11 | Local | Ambos concluíram a missão com ponte e suas sessões locais. O núcleo não exige chave adicional. |
| R07 | 04 | Integrado | O guia e o índice verificados dão às áreas declarações próprias. Cobertura do catálogo ainda parcial. |
| R08 | 07 | Experimental | A prévia local permite uma dúvida independente delimitada. Sem equipe automática. |
| R09 | 07 | Experimental | Há devolução tipada de especialista, sem cadeia de delegação operacional. |
| R10 | 07/12 | Rejeitado | O fluxo experimental acertou 2 dos 24 inéditos. A referência também não cumpriu a meta. |
| R11 | 07/09/10 | Parcial | As consultas e áreas estão disponíveis. A entrada composta não garantiu o encaminhamento completo. |
| R12 | 07 | Parcial | O ensaio reteve efeitos até autorização. Os recibos da candidata permanecem isolados. |
| R13 | 01/12 | Medido | Roteamento instalado e proposta foram aferidos separadamente. |
| R14 | 04/11 | Validado localmente | Uma sessão nova instalou e retirou o exemplo sem mudanças no coordenador. |
| R15 | 04 | Parcial | O teste confere donos declarados. Não cobre uma área que nunca publicou uma declaração. |
| R16 | 06 | Opcional | Cinco consultas com seletores e uma interface de disponibilidade. |
| R17 | 08 | Experimental | Memória isolada por produto, sem uso automático em missões. |
| R18 | 08 | Parcial | Importação local verificada. Sincronização contínua externa fora do ensaio. |
| R19 | 08/10 | Parcial | Há tentativas, provas e receitas sintéticas. Sem centralização de logs privados. |
| R20 | 08 | Experimental | Estados de conhecimento, confirmação e validade verificados em exemplos abertos. |
| R21 | 08 | Experimental | Restauração em pasta separada, retirada prevalente e reconciliação independente. |
| R22 | 08/03 | Pendente | Consultas e casos conhecidos foram medidos. Benefício operacional da memória não provado. |
| R23 | 08 | Parcial | Homônimos isolados. Transferência automática entre produtos adiada. |
| R24 | 08 | Experimental | Renomeação com identidade livre e invalidação por componente exercitadas. |
| R25 | 06 | Local | Exportação sintética do Sprints importada e reimportada. Conta real fora do ensaio. |
| R26 | 10 | Parcial | Playwright real. Cypress apenas no formato controlado. |
| R27 | futuro | Futuro | GitLab, ReportPortal e Confluence reais fora do escopo desta etapa. |
| R28 | 10 | Experimental | Contraste, entrega e retirada validados em prova local. Ponte externa. |
| R29 | 06 | Opcional | Recomendação rastreável sem disparo automático. |
| R30 | futuro | Futuro | Disparo de missões não ativado. |
| R31 | 02/12 | Medido | Julgamento independente com verificação da origem e da releitura. |
| R32 | 02/12 | Parcial | Separação por famílias e contextos. Não demonstra transferência a produtos novos. |
| R33 | 03/12 | Medido | Pares, custos e incerteza por grupo. Sem promoção. |
| R34 | 01/13 | Controlado | Revisão independente, controles, worktrees e PRs em develop. |
| R35 | 01/13 | Controlado | Coordenação local e autores separados. Contingência condicionada ao limite observado. |
| R36 | 03/13 | Entregue localmente | Painel de execução e retrospectiva separados do histórico de missão. |
| R37 | 13 | Entregue | Decisões mapeadas para frentes, evidências, limites e retomada. |
| R38 | 04 | Parcial | Contratos e dependências explícitos. Nenhum plugin ou servidor MCP novo. |
| R39 | futuro | Futuro | Áreas de desempenho e técnicas adicionais fora do escopo. |
| R40 | futuro | Futuro | Serviço compartilhado e sincronização de equipe não ativados. |
