# Exemplo de massa sintética com SQLite

O [exemplo executável](../examples/api-data-sqlite/run.ts) usa o
[ciclo de dados da API](automacao-api-dados.md) para preparar e remover um
pedido e um item. O pedido vizinho começa com quantidade 3 e serve de controle.
O adaptador usa `node:sqlite` do Node.js 24. A execução usa o `tsx` que o
repositório já inclui.

## Executar

Na raiz do QA Intelligence, rode os comandos abaixo com as dependências de
desenvolvimento disponíveis.

```sh
node --import tsx examples/api-data-sqlite/run.ts
node --import tsx --test tests/unit/api-sqlite-example.test.ts
```

O exemplo cria um diretório temporário novo para a massa, o diário e as
evidências. A origem de loopback da política identifica a bancada no diário.
A comunicação ocorre exclusivamente pelos arquivos SQLite locais.

O executável imprime um JSON com o recibo `clean` e as duas amostras do
observador. Em seguida, remove o diretório descartável. Redirecione a saída
para um arquivo se quiser guardar esse JSON.

## Fluxo

1. A [configuração](../examples/api-data-sqlite/config.ts) autoriza uma área
   fixa, duas rotinas com revisões fixas e a dependência do item em relação ao
   pedido. O núcleo reserva a área e registra a intenção antes de gravar.
2. O [adaptador](../examples/api-data-sqlite/adapter.ts) abre uma transação
   `BEGIN IMMEDIATE` para cada escrita. Usa instruções fixas, valores
   parametrizados e colunas explícitas. A referência da tentativa determina
   um ID exclusivo e permite reconciliar uma confirmação perdida.
3. Para encerrar as escritas, o adaptador registra um marcador de quiescência
   associado à reserva, à área e à geração atual. As rotinas síncronas checam
   esse marcador na transação. A recuperação pode avançar a geração.
4. A limpeza remove primeiro o item e depois o pedido. A transação valida
   identidade, referência, área, reserva, tipo e vínculo com o pai. A
   consulta lê até duas linhas para detectar ambiguidade e a remoção exige
   exatamente uma alteração direta e uma total. Dependentes imprevistos
   bloqueiam a remoção. Uma alteração extra por gatilho provoca rollback.
5. O [observador](../examples/api-data-sqlite/observer.ts) roda em outro
   processo no executável. Ele usa conexões SQLite somente leitura e compara
   duas amostras, com pelo menos 20 ms entre elas. Confere a área vazia, a
   ausência dos recursos pela identidade e pela referência, o marcador
   da geração e a massa de controle. Guarda a prova em
   `evidence/observation-*.json` fora da base de massa.

## Interpretar os resultados

| Ocorrência | Recibo e consequência |
| --- | --- |
| A asserção do cenário falhou e a limpeza foi comprovada | Cenário interrompido e recibo `clean`. Preserve a falha do cenário. |
| A referência identifica mais de uma linha | `pending` com `ambiguous-ownership`. A área continua reservada. |
| A inversa encontrou um dependente inesperado | `failed` com `adapter-failed` e diagnóstico `dependent-rows`. Reconcilie o dependente antes de repetir. |
| A inversa alterou uma linha adicional | `failed` com `adapter-failed` e diagnóstico `additional-effects`. A inversa é revertida. Revise o gatilho ou outro efeito indireto. |
| A gravação do marcador de quiescência alterou uma linha adicional | `failed` com `adapter-failed` e diagnóstico `additional-effects` na fase `settlement`. O marcador é revertido e a inversa aguarda reconciliação. |
| O observador falhou ao ler a linha de base, colher uma amostra ou salvar a prova | `failed` com `observer-failed` e diagnóstico `baseline-read-failed`, `sample-failed` ou `evidence-write-failed`. Corrija a causa e repita a observação. |
| A criação confirmou a transação e a resposta se perdeu | O núcleo localiza o registro pela referência e exige nova observação após a limpeza. |
| O pedido vizinho mudou | `failed` com `control-damage`. O diário mantém a área isolada. |

### Consultar as falhas por reserva

O exemplo registra as falhas de quiescência, inversa e observação em
`diagnostics-<reserva>.jsonl`, ao lado da pasta do diário. Depois de
receber um erro de limpeza, use a reserva do recibo para obter os registros.

```ts
const diagnostics = await example.diagnostics(receipt.reservation)
```

Cada registro contém fase, geração da reserva e código. Na inversa inclui
a chave fixa do recurso, `order` ou `item`. O arquivo guarda o histórico da
reserva durante as novas tentativas. O executável imprime o recibo e os
diagnósticos associados em stderr quando a limpeza falha. Guarde essa saída
se precisar consultá-la depois da remoção do diretório temporário.

O processo observador verifica o arquivo da linha de base dentro da pasta
de evidências da bancada. Se o arquivo estiver ausente ou tiver tipo
inválido, o processo registra `baseline-read-failed` e a reserva permanece
ativa. Depois de uma observação válida, o processo imprime o recibo
`clean` ou `recovered` e o documento de prova. A segunda conclusão indica
que o diário avançou a geração durante uma recuperação.

Os registros usam códigos definidos no exemplo e preservam a privacidade da
mensagem original, dos caminhos, dos tokens e dos valores da base. O
recibo do diário continua sendo a fonte do estado, da reserva e da prova
obrigatória. Se o diagnóstico complementar estiver indisponível, consulte
o motivo geral do recibo. Uma falha de cenário continua acessível no
resultado separado da execução.

## Adaptar a outro laboratório

A demonstração cobre criações em uma base sintética, um trabalhador e
operações SQLite síncronas. A quiescência resulta do marcador verificável
e do fato de todas as escritas aceitas no exemplo passarem pelas rotinas
transacionais. As duas amostras confirmam o estado nos instantes medidos.

Para outra suíte, mantenha as instruções e a autorização revisadas em
`tools/config` e `tools/custom`, conforme o
[ciclo de dados](automacao-api-dados.md). Revise o mecanismo de bloqueio,
o contador de linhas, as referências externas, os gatilhos e os efeitos
indiretos no dialeto usado. Use um mecanismo de drenagem próprio para
filas e operações remotas. Reserve as áreas com o responsável do
laboratório e guarde o diário e as provas fora do executor e da instância
descartável.

## Referência ambígua do pedido

Se o item existe, a consulta também confere se o pedido pai pertence à mesma reserva de forma inequívoca. Um pedido ambíguo deixa a limpeza pendente com o motivo `ambiguous-ownership`, antes de tentar apagar o item. O adaptador volta a verificar a propriedade na transação de exclusão. Essa segunda verificação continua necessária porque o estado pode mudar entre a consulta e a escrita. Um erro durante a transação mantém o bloqueio e exige reconciliação.

## Identificar a rotina usada na limpeza

A observação exportada guarda em `routines` os identificadores e revisões das rotinas autorizadas para o plano sintético. O exemplo exige exatamente as duas rotinas do plano e confere a política antes de observar. O campo identifica a configuração da tentativa. O recibo de cada recurso indica quais etapas ocorreram. Preserve a saída se precisar conferir o resultado após o encerramento do exemplo.
