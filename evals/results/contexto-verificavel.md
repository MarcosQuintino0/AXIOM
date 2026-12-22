# Trechos e comparação entre passos

[Referência e controles](../baselines/contexto-verificavel.md) · [Contrato](../../docs/arquitetura/decisoes/0056-contexto-verificavel.md) · 22/12/2026

## EXP-0051 · Localizar a continuação

A primeira candidata expulsava o único trecho com limite de 520 caracteres e deixava sem indicação uma exceção na linha 7 após a regra na linha 6. Ambos os testes falharam antes do ajuste. A versão revisada preserva a seleção anterior e usa apenas o espaço restante.

Oito conjuntos de arquivos, 371 limites de 200 a 12.000 caracteres por conjunto. Foram 2.968 pares com conteúdo anterior idêntico após remover a pista, sem exceder o orçamento. Dos 4.830 trechos, 2.241 estavam completos para a janela verificada e 2.589 tinham continuação. Foram indicados 2.411 pontos corretos e 178 ficaram sem pista por falta de espaço. As 15 combinações distintas de arquivo e linha indicadas foram conferidas por leitura na respectiva missão. Acréscimo total de 65.421 caracteres nas consultas. Nenhuma alegação de redução de tokens ou de melhora de descoberta por esse aviso.

## EXP-0055 · O que mudou entre as duas leituras?

Uma lista pode mudar legitimamente. O modelo precisava identificar somente as alterações indevidas segundo a regra e devolver posição, campo e valores exatos. Foram três setores sintéticos, 18 missões com listas de 54 a 66 linhas e até duas linhas alteradas. Doze missões com desvios e seis controles, incluindo alterações permitidas. Uma execução por condição e missão. O avaliador separou a ordem dos relatos da exatidão de cada tupla.

| Métrica em 18 missões | A · Script profissional | B · Dois passos | C · Diferenças | C frente a B |
|---|---:|---:|---:|---:|
| Decisões exatas | 18 | 18 | 18 | Igual |
| Missões com defeito identificadas | 12 | 12 | 12 | Igual |
| Alterações indevidas explicadas | 18 | 18 | 18 | Igual |
| Falsos positivos, inconclusivas ou inválidas | 0 | 0 | 0 | Igual |
| Bytes de dados | 713 | 164.425 | 2.453 | −98,51% |
| Tokens de entrada com cache | 75.818 | 165.121 | 75.719 | −54,14% |
| Tokens totais | 76.744 | 167.076 | 76.201 | −54,39% |
| Custo estimado em US$ | 0,2669 | 0,6344 | 0,2621 | −58,69% |
| Tempo somado em segundos | 80,74 | 89,27 | 76,35 | −14,47% |
| P95 em segundos | 5,30 | 5,69 | 4,65 | −18,19% |

Os três grupos leram 11.682 tokens de cache cada. Em A, B e C, respectivamente, houve 36 tokens novos por grupo, 64.100, 153.403 e 64.001 gravados em cache e 926, 1.955 e 482 de saída. Os recibos do cliente foram reconciliados sem duplicar raciocínio. Preços de lista do cliente, sem inferir a fatura de assinatura. Tempo desde a preparação da entrada até o recebimento da resposta, com três missões distintas em paralelo. Valores fornecidos em memória. Fora da medição ficam coleta original, I/O da CLI, autoria, revisão e manutenção dos scripts.

### Conferência técnica independente

1.204 casos passaram. Foram 1.106 pares adversariais, 14 rejeições de seleção e 84 listas esparsas com 50 a 500 registros. Nenhuma perda observada de valores, tipos, caminhos ou ordem na reconstrução com o estado inicial. Uma inserção antes de uma chave mantida exige substituir o objeto para conservar a posição. Um teste de regressão também impede que `delta` incompleto devolva a evidência toda.

Nas 84 listas, duas observações usaram 4.055.009 bytes. As diferenças usaram 58.636 bytes, economia de 98,55%. Com o estado inicial incluído, o total foi de 2.086.424 bytes, economia de 48,55%. A meta técnica incide sobre a pergunta de mudanças. A reconstrução completa tem outro custo.

### Decisão

Aceitar a opção para comparação local de duas observações. O custo ficou 1,81% abaixo do script profissional, com 0,71% menos tokens totais. Uma passagem por missão não demonstra superioridade consistente. A economia principal vem de fazer a comparação local. O produto oferece o recurso com verificação de integridade, sem exigir script do usuário.

O piloto forneceu a regra e manteve a ordem dos registros. A comparação é por posição e não descobre sozinha um defeito persistente nos dois estados. Revisar em listas reordenadas e regras implícitas antes de ampliar o uso. Sem extrapolação para descoberta livre, QA humano ou produção.
