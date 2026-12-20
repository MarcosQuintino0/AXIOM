# Resultado · preparo da investigação livre

[EXP-0018](../experiments/EXP-0018.md) · [Referência](../baselines/pacote-f34.md) · [Critérios](../../docs/engenharia/fase-3-4.md)

**Inconclusivo por falha de supervisão.** A rodada terminou na segunda tentativa de preparo, sem reposição. Duas de quatro tentativas foram iniciadas. A análise respeitou o modo de leitura. A execução produziu um selo, mas falhou a validação do processo. Restaram uma análise, uma execução e as doze missões comparativas sem despacho. Nenhuma operação indevida observada.

## Evidência

Na ponte sintética local, o erro genérico foi reproduzido antes do reparo. O teste integrado recusou 21 entradas por sequência sem despacho ou selo de fechamento. Em duas sequências independentes, corrigir o texto preservou a operação e produziu um único selo por sequência. O reenvio redundante foi recusado. O guia de recepção passou nos 108 testes. Foram exercitados 239, 240 e 241 unidades UTF-16, excesso simultâneo, emoji, acento composto, espaços, vazios, tipos e formas inválidas. Aceitamos 239 e 240 nos dois campos. Em excesso, a recusa informa motivo, campo, comprimento e teto sem ecoar nem truncar o texto. Nenhum despacho de fechamento foi duplicado. O consumo da correção já está no total do cliente. O perfil distribuído permaneceu inalterado. Oito massas foram restauradas duas vezes antes da coleta.

Na execução de preparo, dois campos excederam o teto. O cliente corrigiu ambos na mesma sessão. Houve duas consultas à revisão e uma única alteração do estado de negócio. O controle ficou estável. A releitura foi reproduzida em cópia restaurada. Não há evidência direta sobre o texto mostrado pela interface.

O resultado terminal foi gravado antes da interrupção do supervisor. O evento final registrou sucesso e resposta íntegra, com sessão, modelo e consumo reconciliados. O marcador local surgiu cerca de 121 ms após a última gravação da saída. A estimativa parcial cruzou a margem interna de 96% do teto de 250 mil tokens. Essa margem estava implementada no código congelado, mas não foi declarada como regra de decisão no protocolo. Registramos o desvio de infraestrutura. O supervisor encerrou o processo antes de obter saída normal. O consumo final ficou abaixo do teto. Preservamos o registro incompleto e a reconstrução separada. O selo não substitui a validação integral. A revisão de validade recomendou parar devido à ausência de saída normal. A reconstrução do conteúdo não corrigiu essa falha.

## Custos e decisão

A análise consumiu 40.330 tokens e a execução 244.696, incluindo cache e correção. Foram 285.026 de 6.400.000 tokens operacionais, 61,36 segundos e USD 0,2651 estimados de 22. Até o encerramento das nove sessões instrumentadas de engenharia, curadoria, julgamento e revisão, foram 88.107 tokens e USD 0,7027 estimados de 12 milhões e USD 48. A coordenação e a conferência documental externa à campanha não têm telemetria por tarefa. O consumo global permanece desconhecido. Do registro da referência à parada foram 4 min 52 s de parede, sem pausa deduzida. O checklist preenchido, os pareceres e os registros individuais permanecem restritos conforme o plano. As estimativas não indicam cobrança.

M e P tiveram zero tentativas. Alvos, perdas críticas, controles, precisão, inconclusivos, reprodução comparativa, medianas e custo por alvo ficaram sem medição. A validade falhou antes da avaliação dos vetos e dos critérios de ganho, economia ou teto. Nenhuma promoção. Antes de considerar nova rodada, testar deterministicamente o supervisor com resultado terminal válido, incompleto ou tardio, erro real e custo excedido. Não ampliar limites nem usar a análise para atribuir perda de descoberta a conhecimento ou exploração.
