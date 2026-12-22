# Referência para o pedido simples

22/12/2026 · Base de desenvolvimento 811efd4 · Windows, Node 24.11.1 e Claude Code 2.1.354. Opus 5.6 medium contribuiu com o desenho do controle e a decisão de aceitar texto livre. Um processo novo de Sonnet 5.6 medium por estratégia e atendimento, sem conversa anterior. Três processos por lote com posições alternadas. Até 24 turnos e 210 segundos por tentativa, com conferência de 420 mil tokens e US$ 2 na saída.

## O que chega ao modelo

- **S, pedido simples.** Frase curta do QA, sem método prescrito. O ambiente informa dia da versão, limites de leitura, disponibilidade de mudança Git, simulador e histórico nos retornos.
- **P, profissional.** Mesmo pedido e ambiente com uma instrução reutilizável de 464 caracteres. Pede conferência de regra, código, exceções, histórico e regressões, cálculo independente, reprodução em lote, controles, limites e incertezas.
- **Q, QA direto.** Mesmo pedido curto de S. O coletor injeta um procedimento experimental de investigação, com 645 caracteres nos dois primeiros produtos. Orienta também a delimitar conhecimento, buscar outras manifestações da mesma causa e encerrar as consultas quando houver evidência. Na última rodada, a instrução passa a pedir roteiros no lugar de identificadores.

Todos usam o mesmo ajuste de seções dinâmicas do cliente, leitura e busca nativas e um simulador local de operações em lote. Sem catálogo de skills, consultas MCP do kit, navegador, shell livre ou seleção automática de documentos. A diferença é o texto adicional. A orientação de P também pode ser automatizada. O estudo mede um perfil experimental de entrada e a simplicidade do pedido em ambiente já configurado. Não mede uma instalação completa nem tempo de configuração humana.

## Produtos de desenvolvimento

- Locação, cinco remessas independentes de sete registros, 34 arquivos por versão além da mudança de código. A primeira versão introduz o motor. Nas quatro seguintes os testes verificam a remessa no código anterior. É possível executar um lote inteiro em uma chamada.
- Telecom, dez chamados em 90 dias simulados, 53 arquivos por versão além do histórico e da mudança. Cada grupo recebe em arquivo suas próprias respostas integrais anteriores e as mesmas correções do QA somente após os respectivos atendimentos. A decisão muda o resultado de três verificações. Duas manifestações de uma mesma causa em datas distintas contam como uma causa e duas oportunidades. A unidade comercial, a vigência e o canal podem alterar a regra aplicável.
- Cinema, quatro missões independentes com roteiros inventados pelo modelo. Cada sequência parte do estado inicial. Até oito sequências por chamada e doze ações por sequência. O agente vê as operações disponíveis e os efeitos do sistema. A avaliação compara cada estado final com um cálculo de referência fora da sessão.

O Git local dos cenários é sintético e não tem remoto. Há diferenças de código, inclusive módulos novos que podem facilitar a localização da regra. Os cenários não pertencem à reserva de avaliação. Os dias avançam nos arquivos do produto, sem garantia de expiração de cache entre processos.

## Como contar um resultado

Lacrar o material e as tentativas. Reexecutar as transações registradas. Entregar ao revisor os pareceres em ordem de identificadores opacos sem o nome do grupo, com os valores das operações e as regras para conferência. A linguagem pode sugerir a estratégia. Contar decisões e mecanismos corretos, inclusive quando falta execução. Para crédito de prova, exigir valor esperado e observado determináveis e observação correspondente registrada. Quando a regra é insuficiente, exigir reconhecimento da lacuna e observação do valor disponível.

Um atendimento completo requer todas as provas previstas e nenhum alarme indevido. Em lote ou missão saudável exigir concordância concreta observada. Acompanhar controles em separado. Executar um registro adicional saudável ou uma sequência compatível não garante que o controle isole a causa. Uma hipótese explicitamente incerta não constitui alarme. Revisar alegações adicionais e erros de memória.

Somar entradas, gravações e leituras de cache e saída dos recibos. Calcular o preço de lista por atendimento completo dividindo o gasto de todas as tentativas do grupo pelo número de atendimentos completos. Somar os tempos dos processos com preparação local e registro da resposta. Os processos se sobrepõem. Autoria, revisão, auditoria posterior e trabalho humano não estão precificados.
