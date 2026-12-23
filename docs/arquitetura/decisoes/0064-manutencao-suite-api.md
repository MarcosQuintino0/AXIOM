# 0064 · Mapa e manutenção da automação de API

Estado · Aceita · 2026-12-23

## Contexto

Uma suíte de API muda junto com o contrato, as regras e os apoios. Os comandos existentes conferem partes isoladas. O [catálogo de regras](../../automacao-regras.md) mostra citações, o [plano por risco](../../automacao-risco.md) mostra famílias declaradas e a captura mostra uma execução. Faltava responder a quatro perguntas. Uma refatoração perdeu alguma prova? O que falta em cada operação? O que uma mudança alcança? A prova de cada regra já detectou um defeito?

Um teste verde não responde a nenhuma delas. Uma suíte com menos comparações também fica verde.

## Decisão

- Criar `qa automation maintenance proofs|impact|efficacy|map` sobre [um único pedido](../../automacao-manutencao.md). As quatro operações leem os mesmos arquivos e só `map` grava, em uma pasta nova de `.qa/`.
- Reutilizar os formatos existentes: catálogo `schema: 2`, arquivo do `risk plan`, inventário do `api discover`, captura nativa ou convertida e Test Doctor. O único formato novo do autor é o de requisitos de prova, que declara condição, etapa, entidade, campo e esperado.
- Comparar provas pela identidade do requisito, sem o nome do caso, o ID ou o arquivo. A multiplicidade conta. Perda ou enfraquecimento de prova obrigatória sem aprovação de outra pessoa bloqueia. Dúvida pede revisão.
- Ampliar o escopo quando o alcance de uma mudança é ambíguo. O subconjunto afetado serve para iterar, e o aceite pede a suíte completa.
- Creditar detecção somente com o contraste entre entregas da mesma revisão de teste e um controle sem falso positivo.
- Mostrar aprovação da regra, revisão do teste, execução, prova e eficácia como fatos separados. A cobertura oficial do mapa de produto é copiada como recebida.
- Não escrever valores esperados ou observados nos relatórios.
- Criar `qa automation standards size` com avisos de tamanho que orientam e nunca bloqueiam.

Alternativas descartadas:

- Deduzir as provas pela leitura das specs. Um apoio pode esconder ou perder a comparação, e a captura registra o que foi comparado.
- Dar um percentual próprio de cobertura no mapa. Seria confundido com a cobertura oficial.
- Publicar um hash do esperado. Valores curtos, como estados e booleanos, seriam descobertos por tentativa.
- Somar as conferências aos gates. Entregas hoje válidas seriam recusadas sem uso observado que justifique a mudança.

## Consequências

A comparação recusa arquivos em que a mesma leitura poderia comprovar condições distintas. Separe os critérios ou identifique as entidades. As evidências devem pertencer ao mesmo escopo e projeto nativo. A coerência entre lote e tentativas não garante a autenticidade da captura.

O autor mantém mais um arquivo e a pessoa que revisa guarda as aprovações fora da suíte. As suítes atuais continuam válidas sem mudança. Impacto MINOR compatível, sem mudar o número da versão em desenvolvimento.

Limites. A CLI não confirma quem aprovou nem se o requisito descreve bem a regra. Imports dinâmicos e URLs montadas em tempo de execução escapam da análise de impacto. Um contraste demonstra a detecção apenas do defeito fornecido. O ganho em suítes reais ainda não foi medido.

Rever quando houver uso que mostre bloqueio sem motivo, perda que escapou, fila ampla demais ou custo de manter os requisitos maior que o ganho.

Reversão. Retirar os comandos `maintenance` e `standards size`. As suítes não dependem deles para rodar.
