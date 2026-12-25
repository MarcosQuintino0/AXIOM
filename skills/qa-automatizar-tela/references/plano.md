# Formato do plano e o que a prova cobra

Tudo de que você precisa para preencher `tools/plano.json` está aqui. Não leia o código do kit.

```json
{
  "schema": 1,
  "sistema": "pousada",
  "fontes": [{ "id": "F1", "tipo": "documento", "arquivo": "docs/fontes/reservas.md" }],
  "regras": [{ "id": "RES-R4", "texto": "Cancelar exige motivo com 10 letras ou mais", "fonte": "F1", "trecho": "O motivo do cancelamento deve ter no mínimo 10 letras." }],
  "casos": [{ "id": "RES-07", "regra": "RES-R4", "tipo": "limite", "risco": "critico" }],
  "perguntas": [{ "id": "P1", "duvida": "O hóspede pode cancelar no dia da chegada?", "impacto": "Sem resposta não há teste para o dia da chegada", "casosQueMudam": [], "regra": "RES-R4" }],
  "defeitos": [{ "id": "D1", "casos": ["RES-07"], "esperado": "Motivo com 9 letras é recusado", "observado": "A reserva foi cancelada" }],
  "semTeste": [{ "regra": "RES-R9", "motivo": "E-mail ao hóspede não é visível na tela" }],
  "sabotagemAceita": [{ "casos": ["RES-11", "RES-12"], "sabotagens": ["lista-vazia", "item-a-mais"], "motivo": "O teste trata de quem pode cancelar, não da lista" }]
}
```

- `fontes.tipo`: `documento`, `chamado`, `pedido` ou `resposta`. O arquivo é um texto fora do produto. Prefira uma cópia em `docs/fontes/`. O caminho parte da pasta da suíte.
- `casos.tipo`: `positivo`, `negativo`, `limite`, `permissao`, `erro`, `estado` ou `consistencia`. `risco`: `critico` ou `comum`.
- `trecho`: cópia literal da frase inteira que decide o esperado. Pedaço de frase esconde quando ela diz outra coisa. Uma frase pode servir a duas regras. `perguntas.regra` é opcional. Não há outros campos.
- `perguntas.casosQueMudam`: imagine cada resposta possível e liste os casos que ficariam vermelhos com alguma delas. A entrega exige lista vazia: use dados que a dúvida não alcança ou apague o caso. Exemplo: se não se sabe se a lista mostra inativos, o teste de ordem usa só ativos.
- Cada regra precisa de caso, de motivo em `semTeste` ou de pergunta. Cada caso tem um teste com o ID na etiqueta, `{ tag: '@RES-07' }`, em `tests/TELA/assunto.spec.ts`.
- O teste usa o `test` exportado por `suporte/teste.ts`. Ponha ali as telas e os dados que os testes recebem prontos. A etiqueta fica escrita por extenso, no teste ou em cada linha de uma [lista de valores](escrever.md#lista-de-valores).
- O plano é da ferramenta. Quem mantém a suíte lê `docs/regras.md`, que a prova gera a partir dele: escreva `regras.texto` como uma frase que uma pessoa entenda.

## Perguntas e respostas

Toda pergunta de `perguntas` também fica em `docs/perguntas-e-respostas.md`, com o mesmo ID. As sem resposta vêm primeiro.

```md
## Sem resposta

### P1. O hóspede pode cancelar no dia da chegada?

- **O que falta:** o documento fala do motivo, não do prazo.
- **Exemplo:** a reserva começa hoje às 14h e o hóspede cancela às 9h.
- **Recomendação:** permitir até o check-in, como nas outras telas.
- **Enquanto isso:** nenhum teste cobre o dia da chegada.

## Respondidas

### P2. Reserva cancelada pode voltar?

- **Resposta:** Reserva cancelada não volta. O hóspede faz outra.
- **Quem e quando:** Ana, do atendimento, em 12/03/2027.
- **Virou regra:** RES-R12, no teste RES-31.
```

A resposta vira regra: fonte do tipo `resposta` com `arquivo` `docs/perguntas-e-respostas.md` e `trecho` copiado da linha da resposta.

## Regras que valem em qualquer sistema

Use o código no campo `regra` do caso, sem criar a regra. Elas não justificam número, mensagem, limite nem permissão.

| Código | Garante | Não use |
| --- | --- | --- |
| `INV-GRAVA` | O que foi preenchido e confirmado é o que se lê depois | Para valor calculado pelo sistema |
| `INV-ERRO` | Falha do servidor não vira sucesso nem "nenhum resultado", e o digitado não some | Para exigir um texto de erro |
| `INV-DESISTE` | Sair sem confirmar não grava | Em tela com salvamento automático |
| `INV-DUPLO` | Dois cliques criam um registro só | Em ação que soma a cada clique |
| `INV-SOMA` | O total é a soma das parcelas exibidas | Se há desconto, taxa ou ajuste |
| `INV-FILTRO` | A lista filtrada só traz quem atende ao filtro | Para dizer quem deve aparecer ou a ordem |

## O que a prova simula

Ela grava as chamadas de cada teste e repete o teste com um erro por vez. Todo teste que a prova alcança precisa cair com pelo menos um. Em caso `critico`, a gravação e cada campo que o teste preencheu precisam ser acusados por algum teste da suíte.

| Sabotagem | O que simula |
| --- | --- |
| `nao-grava` | A tela recebe sucesso, mas nada foi gravado |
| `campo:NOME` | O campo chega ao servidor com outro valor |
| `erro-vira-sucesso` | Uma recusa aparece como sucesso |
| `sucesso-vira-erro` | O servidor falha ao gravar |
| `lista-vazia`, `item-a-mais` | A lista vem sem itens ou com um repetido |
| `valor:CAMINHO` | Um valor exibido vem trocado |
| `falha-nao-acontece` | A falha pedida com `falharChamada` não ocorre |

`sem efeito` no resumo quer dizer que o servidor recusou o valor trocado ou que o próprio teste responde àquela chamada. Se nada alcança um caso `critico`, a prova pede a sabotagem `nenhuma` em `sabotagemAceita`, com o motivo.

`campo:NOME` grava de verdade o valor trocado no registro do teste, inclusive o nome. Registre a limpeza pelo ID que a criação devolveu.

Nunca mude os dados ou enfraqueça o teste só para agradar à prova: use `sabotagemAceita` com o motivo. Junte num item só os casos que têm o mesmo motivo.
