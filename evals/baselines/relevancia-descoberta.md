# Referência de relevância na investigação

22/12/2026 · Base c83aaa2 da develop. Windows, Node 24.11.1 e Claude Code 2.1.354. Opus 5.6 medium contribuiu com o protocolo. Sonnet 5.6 medium realizou as investigações funcionais. Somente produtos sintéticos de desenvolvimento. Sem acesso à reserva de qualificação.

## Dificuldade e escopo

Cada aplicação tem dois pedidos diretos, dois com combinações, um de integração e um saudável. O investigador vê os manuais, a interface pública e um trecho do cliente. O processamento interno permanece oculto. Cada execução parte do estado inicial. A IA constrói até oito roteiros por chamada, com até 16 ações e 300 caracteres por roteiro. A mudança de dificuldade envolve casos, acesso ao código e gramática. Não atribuir a diferença de acertos entre campanhas a uma única dessas mudanças.

Dois avaliadores receberam somente os pedidos e os materiais acessíveis aos investigadores. Fixaram a decisão a provar antes do confronto com os defeitos de referência. Houve uma segunda consulta para distinguir reserva liberada pelo próprio cancelamento e estoque que muda por vistoria separada. A classificação final foi congelada antes do campo.

| Tipo | Critério | Exemplo |
| --- | --- | --- |
| Obrigatório | A falha muda o resultado solicitado ou impede sua comprovação | Valor da passagem devolvido ao cancelar a ida |
| Relacionado | Há um efeito próprio ligado diretamente à mesma operação ou ao estado alterado | Reversão do assento da mesma passagem |
| Incidental | Não há vínculo necessário com o fluxo avaliado | Pontos do mês anterior visíveis ao consultar estoque |

As duas aplicações têm cinco causas obrigatórias, todas marcadas como críticas pelos autores, e uma missão sem erro. O varejo acrescenta três relacionadas e duas incidentais. Viagens acrescenta quatro relacionadas e uma incidental. A gravidade é interna ao cenário, não uma estimativa de prejuízo real.

## Perfis

- **S** recebe a frase do solicitante com o ambiente e os limites comuns.
- **P** acrescenta uma instrução profissional reutilizável. Inclui revisar exceções e regressões, prever o esperado independentemente e testar controles e sequências.
- **Q** acrescenta ao pedido curto uma orientação automática que prioriza o resultado pedido e uma consequência que compartilha o estado alterado.
- **K** usa o mesmo texto de Q e oferece as quatro consultas reais do kit compilado da referência, via `qa assist --stdio`. A IA decide quando chamar. O contraste com Q mede o efeito de oferecer as consultas, incluindo o custo do catálogo.

Todos têm leitura, busca nativa, simulador e os mesmos arquivos por missão. O manifesto comum lista os manuais. O trecho de cliente está na pasta, sem indicação no manifesto. A resposta de abertura do kit não o lista. A escolha do que ler pode variar entre perfis. Não há indicação de onde está a falha, lista de transações pronta, seleção automática de documentos, conversa anterior nem execução de planos livres pelo kit. O experimento não carrega a skill completa instalada e não mede trabalho humano, persistência entre sessões ou navegação por uma interface gráfica.

## Medição

Duas sessões novas por missão e perfil, com ordem rotativa, até três processos simultâneos e reaproveitamento normal de cache do provedor. Mesmos limites de 24 turnos, 210 segundos e conferência terminal de 400 mil tokens e US$ 1,75 por sessão. O preço de lista inclui o texto e as consultas de cada processo. Tokens incluem entrada comum, gravações, leituras de cache e saída. Somar tempos com preparação local e gravação inicial do recibo. Há sobreposição entre processos. Julgamento posterior, autoria e coordenação não entram no custo de cada perfil.

Conferir os arquivos lacrados, repetir os roteiros e comparar os estados finais com a regra de referência do simulador. Ela compartilha transições com o sistema sintético. Testes com valores fixados separadamente ajudam a detectar erros comuns. A reexecução não é uma reprodução independente em produção. Revisores recebem respostas por identificador opaco sem o nome do perfil. O texto pode sugerir a estratégia.

Uma execução divergente conta como exposição à falha. Crédito de descoberta exige que o relato identifique a condição e demonstre o desvio esperado e observado, com reprodução compatível. Na missão saudável, exigir uma verificação válida do objetivo e conclusão fundamentada. Relatos refutados entram na precisão. A taxa de reprodução considera ainda os encaminhados sem comprovação. Apurar acertos de cada repetição, causas distintas e causas confirmadas nas duas repetições. Para a análise descritiva dos pares, comparar a mesma missão e série. Contar os ganhos de adicionais apenas entre atendimentos completos de ambos os lados, distinguindo quando o preço e o tempo respeitam a margem de 20%. O preço por causa útil divide o custo das duas séries pela união de causas obrigatórias e relacionadas comprovadas.
