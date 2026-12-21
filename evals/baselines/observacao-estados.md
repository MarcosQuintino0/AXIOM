# Referência · observação de estados em sequência

O [EXP-0028](../experiments/EXP-0028.md) partiu da revisão `ed7968e5bb56c23c38b8138887e3980d8e194d4d` de `origin/develop`, Windows, Node 24.11.1 e Claude Code 2.1.351. A CLI identificou `claude-sonnet-5-5` nas 24 sessões. O esforço `high` foi solicitado e o esforço efetivo ficou sem atestado. Este registro vale somente para o EXP-0028. As letras A, B e C pertencem a essa rodada e não equivalem às dos EXP-0025 a EXP-0027.

O manifesto de campo tem SHA-256 `0200b04adc5efa9acffc31e12940cdaa82a1292a3bc416c86b7d4c66d678506f`. O arquivo de lacre das sessões tem SHA-256 `ED6BE68037122F61D3516A2D2D62FECAEF1BF1C2CC564A4E5491C0770C75EE0B`. O lacre do julgamento tem SHA-256 `044b10c83048990a7c0541c8655a6d6277c9d79b10f95656b0c43ce5f777ee63`. Produtos, juízes, prompts, cliente e critérios ficaram em custódia privada fora do Git. O [resultado](../results/observacao-estados.md) traz as contagens.

## Braços e pedido comuns

Os três braços receberam o pedido profissional literal do [EXP-0025](valor-da-investigacao.md#acréscimo-profissional-usado-em-b-e-c), a tarefa do sistema, os limites da sessão e o contrato de prova.

- **A** recebeu somente esse pedido.
- **B** recebeu A e a dica H2, literal: "Observe o estado imediatamente anterior e posterior a cada ação relevante. Compare as mudanças com a regra, inclusive possíveis efeitos laterais em partes do estado que deveriam permanecer estáveis."
- **C** recebeu o mesmo texto de B e um protótipo de cliente que apresenta o delta estrutural automático do estado, em lugar do estado integral, apenas quando a chamada usa a visão padrão e não envia script. C não recebeu a skill completa nem a abertura assistida. Sem classificação semântica, sugestão de alvo ou gabarito.

A hipótese H1 (variar um preparo mantendo o desfecho comum) ficou fora desta rodada. O contraste planejado C−B abrangia a apresentação do delta automático como padrão e seu custo de contexto. O contraste planejado B−A tratava do acréscimo da dica H2.

## Interface e equivalência de acesso

Cada sessão usou um único servidor MCP local, com JSON e um motor JavaScript QuickJS, com três ferramentas: `transacionar`, `consultar` e `relatar`. Os três braços tinham a fonte de negócio literal em JavaScript, as regras, o estado inicial completo, o histórico integral das ações e das leituras e a possibilidade de escrever scripts JavaScript próprios sobre esses registros. Os scripts não acessam ambiente nem arquivos. Toda transação contou na mesma cota, mesmo em lote.

Nos braços A e B a visão padrão era o estado integral, e cada chamada podia pedir um resumo curto ou executar um script. Em C a visão padrão sem script devolvia o delta, e a chamada podia pedir o estado integral, o resumo ou um script. Respostas curtas da operação, histórico e estado inicial estavam disponíveis nos três.

## Sistemas e julgamento

Quatro sistemas funcionais sintéticos e anônimos (T1 a T4), com seis causas previstas e uma crítica por sistema, controles saudáveis e exceções legítimas, sem pista sobre o número de defeitos. Cada sistema teve uma testemunha conjunta das causas, com até 24 operações. Autor e avaliador do pacote não conheciam os braços.

Quatro revisores cegos, um por produto, receberam IDs opacos. O julgamento conferiu o replay completo a partir do estado limpo, a regra, o esperado condicional ao estado imediatamente anterior e o observado no mesmo passo. Cada causa foi contrastada isoladamente com o mesmo prefixo, com intervenção local que corrige só essa causa e preserva as demais. Contrastes globais ficaram separados. Cascatas e duas divergências independentes foram verificadas em fixture externa nova.

Antes do congelamento:

- uma revisão independente esclareceu regras de uma simulação e corrigiu omissões de juízes em três;
- uma segunda validação de 2.000 sequências terminou sem divergência não atribuída;
- o piloto descartável T0 foi resolvido 6/6 por script nos três braços, e um smoke adicional de C conferiu o transporte depois dos ajustes. Ambos ficaram fora das contagens. Houve risco de teto, mantido sem reduzir a cota nem dificultar as referências.

## Execução

- Teto por sessão: 360 s, 40 turnos de ferramenta, 24 operações incluindo recusadas e lotes, 1,2 milhão de tokens com cache e USD 1,50 de tabela.
- Grade de 8 blocos, com ordem contrabalançada dos três braços e cada produto repetido em ordem diferente. Três sessões concorrentes e limpas em cada bloco, em diretórios novos e com ferramentas MCP isoladas. Nenhuma tentativa foi substituída.
- No piloto havia 7 plugins registrados, zero skills e um único MCP local com três ferramentas disponíveis. O isolamento absoluto e o custo da assinatura não foram afirmados.

## Como ler o custo e a janela

O custo é a estimativa da CLI por preço de tabela, sem compra. Tokens somam entrada, saída e cache. As razões pareadas dividem o valor de um braço pelo do comparador no mesmo produto e repetição, e a mediana usa as oito razões. Custo e tokens por confirmação dividem o consumo do braço pelas confirmações por sessão, e ficam indefinidos com denominador zero.

A análise de janelas é auxiliar e posterior ao julgamento. Conta cada operação de um lote individualmente e não mede reconhecimento nem relato sob interrupção. O [resultado](../results/observacao-estados.md#janelas-de-6-12-18-e-24-operações) descreve as duas medidas.

## Como repetir

1. Fixe antes do campo os produtos, o gabarito, o placar, os critérios e a margem até o teto. Estime a margem com um piloto descartável fora da amostra e registre a alcançabilidade da meta sem consultar a reserva.
2. Registre por sessão o que chegou ao agente: a visão padrão, o resumo, o script e, em C, a entrega efetiva do delta. Se a apresentação for dispensada, compare por intenção de uso, sem excluir a tentativa, e não infira eficácia de leitura.
3. Confirme em um controle que remover, adicionar, distinguir nulo de ausência, ordenar arrays e chaves com caracteres especiais não ocultam efeito, e que as leituras completas são as mesmas nos três braços.
4. Calcule o placar rigoroso e, somente se a falta uniforme de atestado do esforço for a única ressalva, o descritivo da configuração solicitada, sem atribuição causal. Preserve as tentativas que falham e separe impedimento estrutural de falha válida.
