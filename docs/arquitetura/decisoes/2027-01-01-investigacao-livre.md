# 2027-01-01-investigacao-livre · A IA investiga livre, e o programa só fala depois

Estado · Aceita · 2027-01-01

## Contexto

A primeira versão do botão [Investigar](2027-01-01-investigar-com-codigo.md) pedia um plano antes dos testes. Depois dele, cobrava perguntas fixas, regras ligadas ao código e uma explicação para cada diferença entre as versões. Em dez chamados do laboratório, ela acertou mais vereditos e gastou metade do tempo de uma IA sozinha com o mesmo código, mas achou menos defeitos: 18 contra 32.

A leitura das conversas mostrou três causas:

- metade dos defeitos perdidos estava fora da lista do plano, e a IA parava quando a lista acabava;
- outros a IA notou e deixou em "não testado" ou em "está correto", porque só havia lugar para defeito provado;
- alguns só aparecem em outra configuração do produto, e a receita só subia uma.

Alternativas descartadas:

- Acrescentar uma pergunta fixa para cada defeito perdido. Cada uma custa em todos os pedidos e só serve para o caso que a criou.
- Mostrar perguntas fixas e a lista do que ficou em aberto depois do parecer. Em nove chamados e uma busca, elas custaram uma rodada a mais e não trouxeram nenhum defeito.
- Mostrar a memória e as regras no começo. Nas medições, a IA passou a consultar em vez de testar e levou o dobro do tempo.

## Decisão

- **Sem plano.** A skill diz qual pergunta o pedido responde, como investigar e quando parar. Os comandos são `git`, `ambiente`, `testar` e `conferir`.
- **Três skills com a mesma base:** chamado ou entrega, procura de bugs e pergunta. O clique no chamado fixa a primeira, e no texto livre a IA escolhe. Uma instrução só para tudo fazia o chamado simples procurar defeito em telas que ele não toca, e a procura parar no primeiro achado.
- **Nada que depende da mudança fica em silêncio.** O programa lê as linhas alteradas, procura em todos os repositórios quem usa os mesmos dados e cobra, em um chamado, um teste ou um motivo para cada lugar. Ele também cobra a mudança cujas provas responderam igual nas duas versões, porque nenhuma delas viu a mudança agir. Sem isso, o parecer não é aceito. É uma conta sobre o diff e o registro dos testes, sem nenhuma lista escrita à mão.
- **Defeito novo leve não reprova.** Ele sai como aprovado com ressalva, e uma falha leve em um canto do que foi pedido também. Reprova o pedido não atendido e o defeito novo que impede uma tarefa no uso normal, perde, altera, calcula ou mostra errado um dado quando a pessoa informou tudo certo, ou fura uma permissão.
- **Todo defeito cita a regra que contraria** ou diz "sem regra escrita". Assim quem lê sabe o que é erro e o que é opinião.
- **Dados da versão anterior.** Um teste pode criar os dados na anterior e abri-los nas duas, como depois de uma atualização. É o único jeito de ver um defeito que só atinge o que já estava gravado.
- **Acervo sob demanda.** Ele vai separado por área e com índice, e a IA procura quando precisa. Ler tudo no começo custava tempo e fazia a IA consultar em vez de testar.
- **O programa fala depois.** No primeiro `conferir`, uma vez só, a AXIOM roda os testes guardados nas duas versões e mostra só o que deu diferente, falhou ou não rodou, com as regras que a IA não citou e as suspeitas que ficaram sem prova. Sem novidade, o parecer segue direto. Nada disso é obrigação.
- **Explicação só do que sumiu, falhou ou virou acusação.** O que apenas mudou de valor aparece na resposta do teste e não volta como cobrança. A mesma perda em vários passos é uma linha só.
- **A IA decide onde aprofundar, e explica.** Em um chamado, depois de ler a entrega, ela diz para cada lugar se basta o uso comum ou se outro dado, estado, pessoa ou ordem pode dar outro resultado ali. O motivo aparece no parecer. O programa cobra que a escolha exista, e não julga a escolha. Antes, um teste por lugar bastava para encerrar: nos onze chamados com entrega maior, a IA chegou a todos os lugares e perdeu oito de 24 defeitos por testar cada um de poucos jeitos. Nos cinco com entrega pequena não perdeu nenhum, e por isso a regra não pede mais teste em tudo. A skill traz quatro exemplos do que costuma pedir teste a fundo, porque sem eles a escolha não achou mais defeitos do que antes ([medição](../../axiom-investigar-objetivos.md#onde-aprofundar)).
- **Problema notado tem lugar.** O parecer separa defeito novo, defeito que já existia e suspeita sem prova. Uma suspeita só fica no parecer com o motivo de não ter prova, e a que sai sem nenhum teste novo pede explicação. Três dos oito defeitos perdidos estavam escritos como suspeita, sem ninguém ter testado.
- **Aprovar exige prova própria.** Um chamado só é aprovado com o que a entrega promete provado por um teste desta investigação. Um teste da memória ajuda, mas sozinho não aprova. Um defeito novo e grave provado reprova, e o parecer não pode fechar como inconclusivo.
- **A origem do defeito vem da comparação.** Um resultado vazio nas duas versões não prova que o defeito é antigo quando o teste usa algo que a entrega criou, ou uma ação que a versão anterior recusava.
- **Defeito que só acontece às vezes também vale.** A AXIOM repete a prova. Se o resultado muda, a IA diz em que condição ele aparece, como duas ações ao mesmo tempo. Ele só é chamado de antigo se também falhou na versão anterior, e nunca é chamado de novo por uma passagem isolada.
- **Outras configurações na receita.** Um teste escolhe uma delas, sem compilar de novo e com dados próprios.
- **Imagens do chamado.** As que uma pessoa já abriu no Painel vão para a sala. A investigação não entra no Zoho.
- **A memória guarda passos, nunca resultados.** Todo teste de um parecer aceito fica guardado. Ele só acrescenta verificação. Os defeitos provados antes aparecem com os chamados antigos, e o que passou não aparece.

Continuam valendo as demais regras da decisão anterior: registro feito pela AXIOM, comparação com o ponto de onde a entrega saiu, terminal limitado, internet desligada, receita por produto e nenhum teto de tempo, custo ou ações.

## Limites conhecidos

Quando um teste tem duas verificações com o mesmo nome, uma que sempre falha e outra que varia, a AXIOM não sabe qual é qual. O defeito aparece como "mudou com a entrega", a aprovação sai com ressalva e uma pessoa decide.

Uma entrega sem defeito pode sair com ressalva quando o teste que mostra um defeito antigo também passa pela correção pedida, porque a AXIOM vê que algo sumiu naquele teste. Contar só o passo que a verificação olhou tiraria o aviso, mas esconderia uma perda nova em testes de tela. Ficou o aviso a mais.

Uma suspeita ainda pode sair do parecer sem explicação quando outro teste rodou depois dela, ou quando outra suspeita ou acusação entrou no lugar. O programa conta quantas havia, e não sabe se são do mesmo assunto.

## Consequências

Impacto MINOR. Receitas e testes guardados continuam valendo sem mudança. Um parecer gravado pela versão anterior tem outro formato e aparece no painel como arquivo que não pôde ser lido.

A IA pode ignorar o que a AXIOM mostra no final, e isso fica registrado na conversa. A qualidade depende mais da IA e menos do roteiro, então a comparação com uma IA sozinha precisa ser refeita a cada troca de modelo.
