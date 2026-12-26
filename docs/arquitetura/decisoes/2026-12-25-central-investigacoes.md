# 2026-12-25-central-investigacoes · Um motor local durável conduz as investigações simuladas

Estado · Aceita · 2026-12-25

## Contexto

O proprietário aprovou o protótipo de uma central de investigações: um clique no chamado inicia o trabalho, a pessoa acompanha sem bloquear e decide o que sai. O fluxo do [0068](0068-axiom.md) atende uma execução por produto e deixa a tentativa interrompida quando o processo cai. Ele não tem fila, reserva de dados nem retomada.

A primeira versão precisava provar o ciclo inteiro sem tocar no Zoho, nos repositórios ou em um produto real. Também precisava evitar que uma demonstração com números prontos parecesse uma prova.

## Decisão

- **Só na simulação.** A central existe no produto fictício Mercado Demo, com endereço reservado, `/p/mercado-demo/`, e pasta própria. Um produto cadastrado não tem missões, não recebe o item no menu e não lê esses dados. O perfil por `AXIOM_PROFILE` não inicia a simulação.
- **O motor executa, o agente sugere.** Só o código do motor chama o laboratório, por uma lista fechada de quatro escritas. Texto de chamado, orientação ou IA nunca cria uma operação, muda o plano ou concede permissão.
  O modo opcional das [investigações reais](2026-12-25-investigacoes-reais.md) deixa o agente propor o plano, sem mudar quem executa.
- **SQLite local.** Fila, eventos, planos, provas e decisões ficam em `missions.db`. O laboratório e o destino fictício têm bancos próprios. Assim o efeito de uma ação sobrevive à queda do motor e pode ser conferido depois. Um bloqueio exclusivo garante um só motor por pasta. Se a simulação não abrir, o restante do painel continua.
- **Intenção antes da ação.** Cada escrita tem uma chave, gravada antes do envio. Depois de uma queda, a sessão antiga perde o direito de gravar e a nova consulta o laboratório pela chave. Efeito encontrado não é repetido. Se só parte de um par simultâneo aconteceu, o cenário recomeça com dados novos, porque a prova de concorrência se perdeu.
- **Duas sessões e uma escrita por base.** A leitura das fontes não espera. A reserva da base vale da primeira escrita ao fim da revisão.
- **A tentativa fixa versão e geração.** Se o ambiente mudar, ela termina sem conclusão e mantém as provas anteriores. Outra versão exige outra tentativa.
- **O defeito é real no laboratório.** Na 4.18.2, dois cancelamentos simultâneos leem o mesmo estado antes da confirmação e registram dois pedidos de estorno. Na 4.18.3, o pagamento é reservado antes da espera. O parecer sai da leitura desses registros. Dois pedidos com um crédito não são descritos como devolução em dobro.
- **Aprovação por conteúdo.** O relato e a nota da versão têm aprovações separadas, ligadas ao destino, à versão, ao texto e aos anexos por um resumo SHA-256. Se a resposta do envio se perder, o painel confere o destino antes de permitir outro envio. A nota só existe depois de um reteste aprovado.
- **IA real por escolha.** O padrão é o agente simulado, sem custo e sem rede. Claude e Codex exigem `AXIOM_AGENTS=1` e a escolha em cada missão. Eles usam o mesmo consultor sem ferramentas do 0068. O modelo do Claude é pedido por função: Opus 5.6 na coordenação e Sonnet 5.6 nas demais. Uma falha fica visível, não vira sugestão pronta e não é repetida sozinha. O custo aparece como indisponível.

Foram descartados um servidor HTTP para o laboratório, porque abriria uma porta de escrita sem necessidade, um serviço de fila externo, porque há um só computador, e reaproveitar as tabelas do fluxo atual, porque a retomada mudaria o significado do histórico de produtos reais.

## Consequências

Impacto MINOR compatível. Endereços, produtos e histórico atuais continuam válidos. O nome Mercado Demo passa a ser reservado no cadastro. Um produto que já usa esse endereço continua nele, e a simulação não aparece.

Há dois caminhos de execução no painel: o fluxo do 0068 para produtos e as missões para a simulação. Isso é aceito enquanto a central é avaliada. Levar as missões a um produto real exige outra decisão, com identificação confiável da versão instalada, isolamento comprovado e um conector de envio com conferência no destino.

Os executores de uma equipe dividem os cenários, mas rodam um por vez na mesma base. A revisão simulada repete o caso em dados novos, sem ler o resultado anterior. Ela confere a reprodução e não equivale à opinião de outra pessoa. A garantia de não repetir vale para o laboratório local, que registra a chave junto do efeito. Um destino externo só oferece o mesmo se também permitir a consulta por chave.
