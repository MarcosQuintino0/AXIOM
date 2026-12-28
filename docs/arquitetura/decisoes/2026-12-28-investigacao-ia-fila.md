# 2026-12-28-investigacao-ia-fila · Investigação com IA de um chamado real da fila

Estado · Proposta · 2026-12-28

## Contexto

A [verificação local](2026-12-28-verificacao-chamado-fila.md) executa todas as leituras autorizadas de um chamado, sem IA. Ela não escolhe o que importa para o pedido nem explica o resultado. Uma IA pode fazer isso, mas o chamado do Zoho pode ter dados de cliente e texto que tenta dar ordens.

Foram descartadas duas alternativas. Enviar o chamado com mascaramento automático dependeria de um filtro que não reconhece todo dado privado. Reaproveitar a confirmação local faria uma pessoa autorizar um envio sem perceber.

## Decisão

- **Duas permissões locais e uma confirmação.** O operador inclui `assistant` na autorização do chamado, com pedido, limite e declaração de dados sintéticos, e inicia o painel com `AXIOM_AGENTS=1`. A tela mostra o que será enviado e usa um formulário com confirmação própria.
- **Envio por lista fechada.** O motor recebe só o pedido, os critérios, nomes, valores esperados e observações sem os passos. O título e a descrição do Zoho não chegam a ele. A cópia de trechos do chamado, endereços e dados que parecem sensíveis bloqueiam a opção.
- **A IA escolhe, a AXIOM lê.** A escolha é por índice do catálogo, dentro do limite. O painel valida os índices e faz as leituras com o mesmo `verify`. O cliente é o Claude Code restrito, sem ferramentas.
- **Autorização refeita a cada passo.** Antes de cada envio e leitura, o painel confere o plano e as permissões. Uma leitura antiga do Zoho é refeita. A versão do laboratório é conferida no começo e no fim.
- **Parecer por acordo.** As leituras e a conclusão da IA precisam coincidir. Sem acordo, ou após uma falha, o resultado é inconclusivo e as observações ficam no registro. As lacunas entram no registro e nada aprova o chamado.

## Consequências

Uma leitura complementar não demonstra por si só que uma lacuna crítica foi resolvida. Como o contrato atual não liga cada lacuna à leitura que a fecha, as lacunas críticas declaradas impedem um parecer favorável até revisão humana. Isso pode aumentar os inconclusivos. Valores lidos que acionam os filtros de privacidade permanecem locais e interrompem o envio seguinte.

Impacto MINOR compatível. Sem `assistant`, a autorização, a confirmação e o resultado da verificação local não mudam. Esta decisão substitui apenas a frase da anterior que excluía IA desse caminho.

O operador responde pelo conteúdo do pedido e pela declaração de dados sintéticos. O filtro de cópia compara trechos de 20 caracteres ou mais e não percebe uma paráfrase com dados de cliente. Um valor inesperado devolvido pelo laboratório também vai ao provedor. A pausa só atua entre etapas. O cancelamento interrompe a consulta em curso e não conserva as leituras parciais.

Os testes usam Zoho, laboratório e agente sintéticos. Eles não medem a qualidade da escolha nem comprovam o uso em um produto real. Essa medição segue o [experimento QA08](../../../evals/experiments/2026-12-28-qa08.md). Para reverter, retire `assistant` do arquivo ou inicie sem `AXIOM_AGENTS`.
