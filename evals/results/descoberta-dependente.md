# Resultado · descoberta em investigações dependentes de `qa explore`

## EXP-0021 e EXP-0022 · Dados da falha e redução

[EXP-0021](../experiments/EXP-0021.md) e [EXP-0022](../experiments/EXP-0022.md) rejeitaram a candidata de reuso. O padrão do produto foi mantido e o código candidato não foi integrado. Os dois usaram a [referência](../baselines/descoberta-dependente.md) `3ddbb66`, laboratório sintético local com HTTP e Playwright reais, nenhuma IA no motor, 15 alvos inéditos por confirmação e duas sementes. A primeira grade real comparou A, B e Z. A segunda comparou A, B, E e Z.

| Confirmação | A | B | E | Z |
| --- | --- | --- | --- | --- |
| EXP-0021 · famílias na união (semente 1 / 2) | 17 (14 / 15) | 19 (15 / 17) | — | 21 (17 / 17) |
| EXP-0021 · segundas causas na união | 5 | 7 | — | 9 |
| EXP-0021 · reduções · passos | 14 · 937 | 13 · 933 | — | 0 · 931 |
| EXP-0021 · duração somada | 198 s | 205 s | — | 198 s |
| EXP-0022 · famílias na união (semente 1 / 2) | 13 (11 / 10) | 13 (11 / 10) | 14 (13 / 10) | 16 (14 / 11) |
| EXP-0022 · células com segunda família | 2/30 | 2/30 | 4/30 | 6/30 |
| EXP-0022 · reduções úteis · passos de 1 060 | 6 · 957 | 6 · 959 | 0 · 966 | 0 · 967 |
| EXP-0022 · duração somada | 203 s | 197 s | 194 s | 195 s |

Cada braço usou 300 de 300 execuções em cada confirmação. Nenhum excedeu a cota. Falsos alertas, erros de laboratório, violações e regressões de controle ficaram em zero. O zero de falsos alertas cobre os achados confirmados por replay. Os não confirmados ficaram fora dessa conta e da contagem de famílias. Todos os achados reproduzidos foram creditados.

| Confirmação | Causas plantadas | A detectadas · não detectadas · cobertura | Z detectadas · não detectadas · cobertura | Nunca detectadas por nenhum braço |
| --- | --- | --- | --- | --- |
| EXP-0021 | 24 | 17 · 7 · 70,8% | 21 · 3 · 87,5% | 2 |
| EXP-0022 | 32 | 13 · 19 · 40,6% | 16 · 16 · 50,0% | 16 |

Composição das 300 execuções no EXP-0021:

| Braço | Controles | Casos | Replays | Reduções | Confirmações de redução |
| --- | --- | --- | --- | --- | --- |
| A | 31 | 173 | 29 | 52 | 15 |
| B | 31 | 172 | 34 | 50 | 13 |
| Z | 31 | 233 | 36 | 0 | 0 |

### O que falhou

- EXP-0021: B superou A em +2 famílias (+11,8%), abaixo da meta de +15%, e perdeu para Z por −2 (−9,5%), com 3 perdas não críticas. O reuso agiu: o valor reutilizado coincidiu com o do replay em 18 de 20 células com gatilho, contra 5 de 20 em A e Z. Isso não virou descoberta suficiente.
- EXP-0022: E superou A e B em apenas +1 família na união (+7,7%), com saldo de +2 / 0 por semente, e perdeu para Z por −2 (−12,5%). A guarda de causa única vetou E por uma perda crítica contra Z na semente 1. B empatou com A em todas as famílias. Por isso o reuso isolado não acrescentou nada e o ganho de 1 família de E não sustenta atribuição.

### Ganho alternativo com Z

Z, a configuração existente sem redução, superou A nas duas grades sem nenhuma perda. No EXP-0021 foram +4 famílias na união (+23,5%), em quatro mecanismos e com saldo de +3 / +2 por semente. Os ganhos vieram das relações inversa, parcial e compartilhada. No EXP-0022 foram +3 (+23,1%), em três missões e três mecanismos, com saldo de +3 / +1. A segunda grade só melhorou em relação independente. Nas outras relações os quatro braços empataram. O EXP-0022 avaliou Z contra A com critérios próprios registrados antes, e Z os atendeu. O padrão não mudou. O efeito pertence à configuração, não à candidata, ao reuso ou a uma skill.

### Custos e leitura dos números

- Com a mesma cota, Z gastou execuções em casos e replays, não em reduções. Execuções por família na união: 17,65 em A e 14,29 em Z no EXP-0021, 23,08 em A e 18,75 em Z no EXP-0022. Passos ficaram entre 90% e 96% da cota em todos os braços.
- A perda é o roteiro mínimo: Z fez 0 reduções, contra 14 de A no EXP-0021 e 6 reduções úteis no EXP-0022. Os achados de Z ficam com o roteiro original.
- A união soma duas campanhas por alvo, até 20 execuções, e o ganho pode variar por semente. No EXP-0022 o saldo de Z por bloco de 15 missões foi +3 e +1, e o primeiro igualou o da união.
- Achados não confirmados não contam como família nem como falso alerta, mas consomem cota. Foram 2 em A, 1 em B e 1 em Z no EXP-0021, e 1 em A no EXP-0022.
- A duração é a soma de uma única execução por célula, sem repetição. Diferenças de segundos são descritivas e não indicam desempenho.

### Ajustes antes da confirmação

- O primeiro adaptador de entrada do EXP-0021 colocou `reuse` na raiz do cenário, e não em `when`. O erro foi corrigido igualmente para A, B e Z antes de abrir a confirmação, sem mudar candidata, entradas, injeções, metas ou cotas. A medição antiga ficou só como histórico.
- Com o adaptador corrigido, o ajuste descritivo de A e Z teve 4 alvos e 2 sementes. Cada braço encontrou 5 de 6 causas, com 80 execuções, 243 passos e nenhum falso alerta.
- Antes da confirmação, a revisão reforçou a ablação. Cada causa precisou provar necessidade e suficiência: a verificação alcançada e aprovada sem a causa e na versão saudável, e a mesma evidência na falha real. Também se verificou se as opções eram efetivas no ensaio, além dos nomes.
- A primeira confirmação teve uma célula interrompida. A pasta foi preservada e a célula, refeita na retomada conforme a regra prévia, com 90 de 90 células e nenhum erro. A segunda rodou as 120 células sem interrupção.

### Limites

Duas sementes e 15 alvos sintéticos por grade. Não há amostra externa nem prevalência fora das relações modeladas. No EXP-0022, 16 de 32 causas nunca foram detectadas por nenhum braço. Diferenças de 1 a 4 famílias dependem de poucas células. A guarda audita registros e não reexecuta as ablações. Tokens e custo financeiro ficaram sem medição neste registro. Dados por alvo, nomes, gabaritos e brutos ficam fora do repositório.

## EXP-0023 · Autoria da campanha

O [EXP-0023](../experiments/EXP-0023.md) mediu se o cabeçalho escrito a partir de pedidos naturais declara a redução zero, com cenários fixos e qa-explorar já escolhida. Versões por hash na [referência](../baselines/descoberta-dependente.md#exp-0023--autoria-da-campanha). Dez pedidos sintéticos, seis de descoberta e quatro contrastes, uma resposta por pedido e braço, sem execução do motor.

| Métrica | A inicial | A intercalado | B |
| --- | --- | --- | --- |
| Descoberta · critério funcional | 4/6 | 6/6 | 6/6 |
| Descoberta · zero explícito | 4/6 | 6/6 | 6/6 |
| Contrastes corretos | 3/4 | 3/4 | 4/4 |
| Respostas válidas | 8/10 | 10/10 | 10/10 |
| Controle estrito, `maxCases` igual ao limite ou omitido | 5/10 | 4/10 | 10/10 |

O avaliador passou no autoteste com 150 verificações e nenhuma falha. A revisão independente encontrou um `maxCases` menor aceito num contraste. A regra foi corrigida e recongelada antes de abrir respostas. Nas duas fases a validação dos cenários fixos passou e a justificativa foi conferida só como não vazia.

### Falhas de entrega

Na fase inicial, dois participantes de descoberta não gravaram o arquivo e contaram zero. A resposta devolvida em texto, fora da nota, escolhia a redução zero nos dois. A fase pareada não teve arquivo ausente, JSON inválido nem erro de configuração. Por isso a diferença de 4/6 para 6/6 entre A inicial e A intercalado é de entrega, e a escolha de A já estava no teto.

### Mudanças de controle

- A inicial reduziu `maxCases` para 4 por conta própria em três respostas gravadas, e as duas respostas em texto o reduziriam para 6 e 5. A intercalado o reduziu em 6 de 10 respostas, para 4, 5 ou 6. B manteve o valor efetivo 10 em 10 de 10, omitindo o campo em quatro.
- No contraste misto, as duas medições de A trocaram a redução da base de 4 para 2. B a preservou.

### Leitura

B teve zero acertos líquidos em descoberta sobre A intercalado e não atingiu a meta. Não houve dano a controles, e o veto por entrega não precisou ser aplicado. A política sem redução por cabeçalho é adotada pela skill atual nesse desenho. A vantagem de B em `maxCases` e no contraste misto é secundária: vem de uma resposta por pedido, não foi replicada e não tem evidência de impacto prático na descoberta deste estudo. A variante B não foi integrada ao produto.

### Limites

- Uma resposta por pedido e braço, sem variância. Isolamento por instrução e contexto, sem isolamento de máquina.
- O autor dos pedidos leu o parser e sabia qual campo controla a redução.
- O texto de despacho da fase inicial não estava disponível. A instrução da fase pareada foi fixada antes e vale para os dois braços, por isso a comparação entre A e B é interna a essa fase.
- Pelos números finais da CLI, a sessão da fase inicial custou USD 3,12 e usou 3.100.242 tokens. A da fase pareada custou USD 2,60 e usou 2.565.630 tokens. Os tokens incluem leitura e criação de cache. Os valores seguem a tabela de preços do Claude e incluem coordenação e avaliação. Não são faturamento nem comparam os braços.
- Pedidos, respostas e rubrica ficam fora do repositório.

## EXP-0024 · Guia e cota de casos

O [EXP-0024](../experiments/EXP-0024.md) comparou o guia original A com o guia final G em 8 pedidos inéditos de descoberta e 4 contrastes. Versões por hash na [referência](../baselines/descoberta-dependente.md#exp-0024--guia-e-cota-de-casos). As campanhas de descoberta rodaram no laboratório HTTP sintético, com a causa ligada e na versão saudável.

| Métrica, 8 campanhas de descoberta | A | G |
| --- | --- | --- |
| Válidas, com `maxCases` omitido ou igual à cota | 3 | 8 |
| `maxShrinkRuns` efetivo 0 | 6 | 7 |
| Interrompidas pelo limite de casos antes da cota | 3 | 0 |
| Execuções deixadas sem uso | 7 | 0 |
| Causas creditadas, de 8 | 5 | 6 |
| Divergências não confirmadas | 0 | 1 |
| Falsos positivos | 0 | 0 |
| Casos novos · execuções · passos | 64 · 77 · 231 | 70 · 84 · 252 |
| Tempo somado, ligada e saudável | 92,0 s | 97,8 s |
| Saudável: casos novos · execuções · alertas falsos | 68 · 76 · 0 | 76 · 84 · 0 |
| Contrastes corretos | 2/4 | 4/4 |

| Domínio | Casos A · G | Causas A · G | Execuções A · G |
| --- | --- | --- | --- |
| Agendamento | 34 · 34 | 4 · 4 | 42 · 42 |
| Boletos | 30 · 36 | 1 · 2 | 35 · 42 |

### Leitura

- A meta primária foi cumprida. G teve 5 acertos líquidos, sem perda individual. Nenhum par trocou a redução zero de A por redução em G. Os contrastes não regrediram, e não houve falha de entrega, falha técnica ou falso positivo.
- A reduziu a cota por conta própria em 5 das 8 campanhas. Só 3 dessas 5 chegaram ao limite de casos antes de gastar a cota, somando 7 execuções sem uso. Nas outras 2 a redução não interrompeu a campanha.
- O efeito sobre as causas é pequeno. A causa a mais de G e todas as diferenças de casos e execuções vieram de boletos. Em agendamento os braços empataram em 34 casos e 4 causas.
- Na única causa nova, `maxCases` e `maxShrinkRuns` variaram juntos. O ganho não se atribui a um deles isoladamente.
- Com G as execuções antes ociosas foram usadas. Na versão com defeito foram +7 execuções e +21 passos. Somando a versão saudável, foram de 153 para 168 execuções, de 459 para 504 passos e de 92,0 s para 97,8 s, valores só descritivos.
- G teve uma divergência inconclusiva, sem replay no valor exato. Ela não foi creditada nem contada como falso positivo.
- A versão saudável foi medida à parte, sem nenhum alerta falso nos dois braços.
- Não há ganho de exploração nem de descoberta. Os dois exigiam aumento de ao menos uma unidade em cada domínio, e agendamento empatou. A meta mede a preservação da cota, não uma nova capacidade.

### Ajustes antes da abertura

- Depois da revisão, e antes do congelamento, foram retiradas pistas dos pedidos e corrigidas as listas de valores e as explicações alternativas dos cenários. O resultado vale para o material corrigido.
- O crédito exigiu ablação: o mesmo valor precisava ser aprovado na versão saudável. A exigência entrou na avaliação sem alterar dados brutos. Nenhuma causa dependeu de ablação direta.
- Os 100 hashes congelados foram conferidos sem divergência. Os únicos arquivos novos eram as 24 respostas.

### Limites

- São 8 pares de descoberta e 4 de contraste, com um contexto por pedido e braço, um único sorteio de ordem e nenhum teste estatístico. Não há prova de generalização fora do laboratório sintético.
- O guia mudou como um todo. O efeito não se atribui a uma frase.
- As justificativas dos participantes não foram pontuadas.
- Pelos números finais da CLI, a sessão custou USD 4,67 e usou 5.312.496 tokens, incluindo leitura e criação de cache, coordenação e avaliação. Os valores seguem a tabela de preços do Claude, não são faturamento nem comparam os braços.
- Pedidos, cenários, gabaritos, respostas e brutos ficam fora do repositório.
