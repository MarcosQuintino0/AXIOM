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

- **Sem plano.** A instrução diz qual pergunta cada tipo de pedido responde, como investigar e quando parar. Os comandos são `git`, `ambiente`, `testar` e `conferir`.
- **Quatro tipos de pedido:** chamado, liberação, tela ou área e pergunta. Os dois primeiros são aprovados ou reprovados.
- **O programa fala depois.** No primeiro `conferir`, uma vez só, a AXIOM roda os testes guardados nas duas versões e mostra só o que deu diferente, falhou ou não rodou, com as regras que a IA não citou. Se nenhuma verificação respondeu diferente nas duas versões, ela avisa que o efeito da mudança ainda não apareceu e mostra o que mudou. Isso não é uma pergunta fixa: vem do registro dos testes, e em 13 investigações de treino só apareceria nas duas que perderam a regressão. Sem novidade, o parecer segue direto. Nada disso é obrigação.
- **Explicação só do que sumiu, falhou ou virou acusação.** O que apenas mudou de valor aparece na resposta do teste e não volta como cobrança. A mesma perda em vários passos é uma linha só.
- **Problema notado tem lugar.** O parecer separa defeito novo, defeito que já existia e suspeita sem prova.
- **Aprovar exige prova própria.** Chamado e liberação só são aprovados com o que a entrega promete provado por um teste desta investigação. Um teste da memória ajuda, mas sozinho não aprova. Um defeito novo provado reprova, e o parecer não pode fechar como inconclusivo.
- **A origem do defeito vem da comparação.** Um resultado vazio nas duas versões não prova que o defeito é antigo quando o teste usa algo que a entrega criou, ou uma ação que a versão anterior recusava.
- **Defeito que só acontece às vezes também vale.** A AXIOM repete a prova. Se o resultado muda, a IA diz em que condição ele aparece, como duas ações ao mesmo tempo. Ele só é chamado de antigo se também falhou na versão anterior, e nunca é chamado de novo por uma passagem isolada.
- **Outras configurações na receita.** Um teste escolhe uma delas, sem compilar de novo e com dados próprios.
- **Imagens do chamado.** As que uma pessoa já abriu no Painel vão para a sala. A investigação não entra no Zoho.
- **A memória guarda passos, nunca resultados.** Todo teste de um parecer aceito fica guardado. Ele só acrescenta verificação.

Continuam valendo as demais regras da decisão anterior: registro feito pela AXIOM, comparação com o ponto de onde a entrega saiu, terminal limitado, internet desligada, receita por produto e nenhum teto de tempo, custo ou ações.

## Limite conhecido

Quando um teste tem duas verificações com o mesmo nome, uma que sempre falha e outra que varia, a AXIOM não sabe qual é qual. O defeito aparece como "mudou com a entrega", a aprovação sai com ressalva e uma pessoa decide.

## Consequências

Impacto MINOR. Receitas e testes guardados continuam valendo sem mudança. Um parecer gravado pela versão anterior tem outro formato e aparece no painel como arquivo que não pôde ser lido.

A IA pode ignorar o que a AXIOM mostra no final, e isso fica registrado na conversa. A qualidade depende mais da IA e menos do roteiro, então a comparação com uma IA sozinha precisa ser refeita a cada troca de modelo.
