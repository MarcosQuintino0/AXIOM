# Validação V5 da investigação funcional cega

Em 12 de dezembro de 2026, 26 sessões investigaram 12 cenários. V5 identifica a campanha. O resultado recomenda revisão por QA e ainda não sustenta substituir um analista.

## O que mudou

A [investigação por fluxos](fluxos.md) liga riscos a efeitos observáveis e busca um controle seguido de uma variação. O agente recebe a próxima lacuna conforme a evidência alcançada. O ciclo de reutilização verifica se um recurso liberado volta a funcionar. O navegador passou a admitir espera pela mudança de texto. Resumos curtos preservam o caminho para a evidência integral.

## Comparações com os mesmos cenários

| Rodada | Pares, incluindo controles | Alvos confirmados antes | Depois | Diferença de tokens | Diferença de tempo somado |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pedido simples → skill inicial | 5 | 2 de 5 | 2 de 5 | +598.175 | +238 s |
| Inicial → fluxos | 2 | 0 de 1 | 0 de 1 | +53.394 | +28 s |
| Inicial → ciclos | 5 | 1 de 4 | 2 de 4 | −569.621 | −102 s |
| Inicial → sincronização | 2 | 2 de 2 | 1 de 2 | −474.016 | −23 s |

As rodadas compartilham algumas sessões de referência. Cada linha compara versões sobre o mesmo subconjunto. Os dados não permitem comparar diretamente linhas diferentes nem atribuir causalidade a uma mudança isolada.

Na etapa de ciclos houve duas descobertas a mais e uma perda de confirmação durante a reexecução. Na última etapa, as duas versões localizaram os dois problemas. A nova versão agrupou operações independentes e uma espera do formulário interrompeu o teste antes da comparação da resposta da API. O contraste bruto foi registrado, mas ficou fora do placar.

## Método e resultados

Cada investigação usou GPT-6.2 Sol com esforço alto, contexto novo, cliente restrito, até cinco experimentos e 80 passos. O controle de acesso dos agentes foi por protocolo e auditoria. Nenhuma sessão recebeu o gabarito. Os pareceres de um segundo agente após o lacre complementam a avaliação. O juízo não foi humano. Dois preparos excederam os limites permitidos antes da investigação e foram refeitos.

- Dos dez alvos distintos, seis foram reproduzidos por pelo menos uma estratégia. Entre as 22 oportunidades com defeito, houve nove acertos exatos e 13 sem confirmação. As quatro execuções restantes eram controles de dois cenários.
- Os agentes localizaram os dois problemas em revisões do Memos em pelo menos uma estratégia. Nenhum dos quatro alvos exatos das bibliotecas foi confirmado. Nesses casos, as sessões receberam o manual e operações públicas, sem os fontes internos. A avaliação mede investigação funcional, separada da execução de suítes históricas.
- Os 34 relatos incluem nove acertos exatos, dez divergências adicionais aceitas, cinco duplicatas de casos catalogados e dez inconclusivos. Houve zero falsos positivos demonstrados. A revisão conservadora manteve dúvidas de contrato e sincronização. As repetições impedem interpretar o total de relatos como defeitos únicos.
- Houve 128 experimentos, 13 erros técnicos, 717 asserções previstas e 121 sem resultado. Nas 256 reexecuções, 32 tiveram erro técnico. Uma rechecagem suplementar ficou separada da pontuação.
- Os investigadores somaram 70 min 23 s e 14.620.184 tokens, incluindo 13.683.840 de entrada em cache. A entrada nova mais saída totalizou 936.344 tokens. A saída compacta caiu de 699.521 para 511.528 caracteres sobre os mesmos 128 resultados. Esse indicador mede tamanho de texto.
- Após o encerramento, a revisão passou a identificar uma resposta HTTP divergente já observada antes de uma interrupção. O processamento dos 256 registros indicou uma pista. A recomendação de isolar o efeito principal e esse diagnóstico ainda precisam de nova avaliação cega.

## Próxima avaliação

A fila privada separa cem casos históricos, cem inseridos e cinquenta controles pareados em duzentos grupos. Quarenta e dois novos pares históricos foram reproduzidos e reservados. Há casos já conhecidos nas demais coleções. A fila não foi executada integralmente. Ainda é necessário congelar a versão, repetir cada estratégia e incluir sistemas empresariais independentes com severidade conhecida. Relatos, gabarito, registros e identificadores de cenários ficam fora do produto.
