# 2027-01-01-investigar-com-codigo · O botão Investigar usa terminal e uma cópia descartável

Estado · Aceita · 2027-01-01 · Ajustada no mesmo dia por [Investigação livre](2027-01-01-investigacao-livre.md), que retira o comando `plano` e as perguntas obrigatórias

## Contexto

O painel lia o chamado e parava ali. As [investigações do Mercado Demo](2026-12-25-investigacoes-reais.md) usam agentes sem ferramentas e deixaram o produto real para outra decisão. As medições do laboratório privado mostraram que uma IA com código, Git e o sistema rodando encontra cerca do dobro do que encontra sem eles.

Uma versão anterior do fluxo montava um dossiê antes de a IA começar. Ele escolhia as regras pelas palavras do chamado. Com jargão ou sem o nome da tela, as regras certas não apareciam.

Alternativas descartadas:

- Dar à IA um terminal livre neste computador. Um chamado é texto de terceiros e poderia pedir qualquer coisa.
- Deixar a IA relatar os próprios testes. Ela poderia declarar um teste que não rodou.
- Um fluxo e uma skill para cada tipo de pedido. Nas medições, nenhuma skill do catálogo foi aberta pela IA.

## Decisão

O proprietário autorizou, para a investigação de produtos cadastrados, duas exceções às regras anteriores:

- a IA usa um terminal limitado a ler a sala, escrever na pasta `trabalho` e chamar os comandos da AXIOM. O Git também é um comando da AXIOM, porque o programa original tem opções que executam outros programas e leem fora do repositório;
- as duas versões do produto rodam em uma cópia descartável, sem remoto Git. O original continua somente leitura, e a AXIOM compara o estado dele antes e depois.

O fluxo tem um agente, um texto curto de instrução e quatro comandos:

| Comando | O que a AXIOM faz |
| --- | --- |
| `ambiente` | Lista arquivo, função e número de usos do que mudou e sobe a entrega e a versão anterior com os mesmos dados, enquanto a IA lê e planeja |
| `plano` | Registra o que o pedido exige e o que a mudança pode quebrar. Só depois acrescenta as perguntas de toda entrega ou de toda busca, regras ligadas ao código e testes guardados |
| `testar` | Roda cada teste nas duas versões, do estado inicial, e compara tudo o que o produto respondeu |
| `conferir` | Confronta o parecer com o que rodou e devolve o que falta |

A versão anterior é o ponto de onde a entrega saiu. Comparar com a ponta de outro ramo faria o trabalho dos outros parecer algo que a entrega tirou.

Regras que valem para todos:

- **A AXIOM é dona do registro.** Um item só aparece como provado se o teste rodou. Um parecer que o registro não sustenta vira inconclusivo. Quem diz se o defeito é novo é a comparação entre as duas versões, e não a IA. Uma falha nova entre as provas basta. Falha que sai do teste, valor esperado que muda depois da falha e exigência que sai do plano pedem uma explicação, que aparece no parecer.
- **Chamado, conferência, busca e pergunta terminam de formas diferentes.** Só os dois primeiros são aprovados ou reprovados. Na conferência ninguém reclamou de nada, então só um defeito novo reprova, e o que já existia é listado à parte. Uma perda que a documentação, o Acervo aprovado ou um texto do produto já avisava antes da entrega vira ressalva, e uma pessoa decide. Comentário do código não conta como regra. Um defeito que antes também falhava, com outro resultado, também é ressalva. Aprovar sem rodar a versão anterior aparece no título do parecer.
- **Algumas perguntas não dependem da memória da IA.** Nas medições, a mesma IA com o mesmo texto ora testava o campo novo junto com os antigos, ora esquecia, e a perda passava. Por isso a AXIOM cobra, em toda entrega, o que é novo junto com o que a ação já fazia, em um dado fora do estado comum, e repetido ou em outra ordem. Ela também segue, dentro da função, cada valor que a entrega passou a calcular de outro jeito e cobra as linhas que não mudaram e o recebem. Uma busca não tem mudança para seguir, então as perguntas dela são os lugares em que uma tela que parece boa costuma falhar. Cada pergunta termina em teste ou em um motivo que aparece no parecer.
- **Cada produto tem uma receita.** Ela fica na área privada da AXIOM e diz como compilar, subir, criar os dados e entrar. Sem receita, nada roda e nada é dado como provado.
- **Internet desligada.** O teste só fala com este computador e não grava fora da pasta de provas. O produto e o navegador recebem um proxy que recusa tudo, e o que o produto tentou acessar aparece no parecer. Envios que não passam por proxy, como SMTP, precisam ser desligados na receita. O parecer lista o que ela desligou.
- **Um teste só se repete quando a repetição pode dizer algo novo.** Um valor que muda sozinho não é diferença, e por isso a AXIOM roda de novo o teste que mostrou uma. Nas medições, quase todos se repetiam por causa do código que o produto sorteia para cada registro. Agora ela aprende esse código uma vez em cada pedido ao sistema, só o ignora se as duas versões o sorteiam e diz à IA o que passou a ignorar. Se a receita permitir, vários testes rodam ao mesmo tempo, cada um com as suas duas versões. Nenhum teste deixa de rodar para ganhar tempo.
- **Um defeito antigo não esconde uma perda nova.** Se um teste do defeito antigo mostra que a versão anterior tinha algo que a entregue não tem, a AXIOM cobra um defeito à parte ou o motivo, que aparece no parecer e vira ressalva no título.
- **A receita é provada sem IA.** `npm run axiom:receita` sobe as duas versões, mostra que um endereço privado recusa quem não entrou, entra com cada pessoa e repete a partir do estado inicial. Dados criados fora da pasta de dados são recusados, porque um teste mudaria o seguinte.
- **Teste guardado não tem resultado.** Ele guarda passos, o que observar e a regra. Volta em investigações futuras para ser rodado de novo e nunca dispensa teste.
- **Sem limite de custo, tempo ou ações.** A única interrupção automática é a de um teste parado há cinco minutos.
- **Nada é publicado.** O parecer fica neste computador.

## Consequências

Impacto MINOR compatível. A receita é um cadastro feito uma vez por produto e precisa de alguém que conheça o ambiente. A investigação usa a assinatura do Claude Code instalado.

O limite do terminal é feito por regras de comando do cliente e não substitui uma máquina isolada. Cada teste é um arquivo escrito pela IA e roda em um processo sem internet, sem abrir programas e sem gravar fora da pasta de provas. Esse processo também grava o próprio registro, então um teste feito para enganar poderia falsificar o seu resultado. Os arquivos dos testes ficam guardados para conferência. A compilação da receita roda com a rede do computador, porque instala dependências. Os dados iniciais são criados em cada versão, então um defeito que só aparece ao migrar dados antigos fica fora.

Reveja a decisão se um produto precisar de banco compartilhado, se o cliente mudar as regras de permissão ou se surgir um caso de saída para a internet que o proxy não barre.
