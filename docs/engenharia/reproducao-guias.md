# Reprodução independente de guias

O estudo mede se alguém consegue indicar, só pelo guia HTML, as ações que
reproduzem uma divergência. A hipótese é que uma leitura basta para identificar
os controles, os dados, a regra e o resultado investigado. O teste termina na
primeira resposta. O Chromium executa as escolhas em uma nova sessão local.

## Resultado de 14/12/2026

Um agente independente recebeu o guia em contexto limpo e completou **4 de 4
ações** em uma tentativa. Indicou 220 centavos como valor esperado e 240 como
valor observado. A execução das ações no Chromium exibiu 240 centavos.

| Medida | Resultado |
| --- | --- |
| Casos e leitores | 1 caso sintético de desenvolvimento, 1 agente e 0 humanos |
| Tempo de leitura e preenchimento declarado pelo agente | 7,392 s |
| Tempo de execução das escolhas no Chromium | 1,076 s |
| Dúvidas, ambiguidades e lacunas declaradas | 0, 0 e 0 |
| Ferramenta e caso | V0.0.1 e `QA-23-ui-v1` |
| Referência de código | `01c821620e30e6c09bb9d4c86862705a6f9eaec9` com o estudo em desenvolvimento |
| Estudo e apuração locais | `case-K5SKfH` e `score-GpYMnz` |
| SHA-256 do guia entregue | `1e9acd71fda606ebca1b5d6d8c13e7dab7c951ac2cb151b4bd4b0d9e0d7ba2ca` |

O tempo declarado vem das duas marcas UTC da resposta. Não inclui a preparação
do caso nem mede o tempo de uma pessoa operando o produto. O agente registrou
um pseudônimo. Modelo, esforço, tokens e custo ficaram sem medição. Uma
tentativa com um único guia é evidência apenas para essa leitura. Faltam
outros guias e participantes humanos para avaliar a experiência de leitura.

## Preparação e entrega

Prepare Node 24, as dependências e o Chromium conforme os
[padrões de engenharia](padroes.md). Execute na raiz do projeto.

```sh
npm run build
npm run guide:study -- prepare
```

O [laboratório](../../scripts/readability/lab.ts) adapta a regra de cobrança
do [exemplo de ciclo](../../examples/validated-cycle.ts) para um formulário
interativo. A preparação usa os comandos reais `run` e `close`. Se o resultado
da asserção divergir da referência, a emissão do guia é interrompida.

1. Anote o identificador `study` e a pasta `reader` indicados na saída.
2. Entregue uma cópia isolada de **apenas** `reader` a um participante sem
   contexto da investigação. Ela contém o guia, as instruções e o formulário
   vazio. Mantenha este documento, o código, a sessão e as demais respostas
   fora do material de leitura.
3. Peça uma única resposta antes de informar qualquer resultado. Preserve
   cada JSON recebido fora de `reader`. Registre inclusive tentativas
   incompletas. O leitor informa o tipo `agent` ou `human`, uma identificação
   sem dados pessoais e as horas UTC. Se não houver medição, ambas ficam
   nulas. Para um agente, registre modelo e esforço conhecidos.
4. Para comparar, entregue a mesma cópia separadamente a um humano e a um
   agente. Execute a apuração depois das duas respostas, sem instruções
   adicionais para um dos leitores.

## Apuração

Substitua `ID` pelo identificador recebido e use os caminhos dos arquivos
de resposta. Escolha a primeira forma para uma leitura ou a segunda para um par.

```sh
npm run guide:study -- score ID agente.json
npm run guide:study -- score ID agente.json humano.json
```

O [avaliador](../../scripts/readability/score.ts) verifica os hashes do caso
e do guia e aceita somente cliques, preenchimentos e leituras por rótulo.
Cada resposta é executada em um navegador novo, em série, com limite de 15
segundos por execução. Os arquivos ficam em
`artifacts/guide-study/ID/score-*/`. Guarde o `score.json` com os resultados
e os registros do navegador. Publique apenas resumos revisados.

- A completude divide o número de ações corretas consecutivas desde o início
  pelo tamanho da sequência de referência. A primeira diferença de ação,
  ordem, rótulo ou valor interrompe a contagem.
- O sucesso exige a sequência inteira, sem ações extras, o valor esperado e
  o observado no guia e a reprodução do resultado na leitura final do navegador.
  A conferência é literal e pode rejeitar uma formulação equivalente.
- Uma falha técnica na abertura, na captura final ou durante a sequência correta
  deixa o sucesso e a completude nulos. Investigue essa execução separadamente.
  Uma escolha divergente que impede prosseguir fica registrada como `blocked`.
- Dúvidas, ambiguidades e lacunas são contagens de registros declarados pelo
  leitor. As frases ficam preservadas na resposta. Em um par válido,
  `agentMinusHuman` subtrai os valores humanos dos valores do agente. Sem o
  par, `comparison` fica nulo.

Os [testes do estudo](../../tests/contracts/guide-study.test.ts) usam duas
respostas simuladas para conferir a comparação, inclusive uma resposta com
valores copiados e quantidade incorreta. Esses dados ficam fora da amostra.

## Primeira leitura independente

Em 14/12/2026, um agente em contexto limpo recebeu apenas o pacote de leitor
do caso sintético QA-23-ui-v1. Informou quatro ações na ordem correta,
esperado de 220 centavos e observado de 240 centavos. O Chromium confirmou
240 centavos em 1,076 s. O leitor informou 7,392 s de leitura, sem dúvidas,
ambiguidades ou lacunas. Um caso e um leitor automatizado não permitem
estimar a taxa de sucesso de usuários humanos. O comparativo ficou nulo.

Identificador do guia (SHA-256):
`1e9acd71fda606ebca1b5d6d8c13e7dab7c951ac2cb151b4bd4b0d9e0d7ba2ca`.
