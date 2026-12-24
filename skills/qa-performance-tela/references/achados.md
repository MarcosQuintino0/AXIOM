# Achados de tela

Os achados de tela vão em `achados_de_tela`, no mesmo `achados.json`. Você escreve texto e referências; a CLI escreve os números e o título. `achados`, `sem_recomendacao` e `limites` são obrigatórios, mesmo vazios.

```json
{
  "formato": "performance-achados-v1",
  "achados": [],
  "achados_de_tela": [
    {
      "id": "PERF-101",
      "acao": "Abrir o extrato do cliente",
      "tela": "Extrato do cliente",
      "prioridade": "alta",
      "comparacao": "extrato-uma-passada",
      "explicacao": "A tabela demora e a tela fica sem responder enquanto é montada.",
      "causa": { "texto": "Cada linha soma de novo todas as anteriores.", "evidencias": ["E1"] },
      "solucao": {
        "hoje": "Para cada linha, a tela percorre a lista inteira.",
        "muda": "Os saldos são calculados uma vez e cada linha só lê o seu.",
        "motivo": "O trabalho deixa de crescer com o quadrado da lista."
      },
      "riscos": [
        {
          "alvo": "Valor do saldo",
          "conclusao": "não muda",
          "descricao": "A lista já chega ordenada pelo mesmo critério da soma, e a conta continua em centavos.",
          "situacao": "nenhum-impacto-encontrado",
          "evidencias": ["E1"]
        }
      ],
      "evidencias": [
        {
          "id": "E1",
          "tipo": "codigo",
          "mostra": "Soma dentro do laço das linhas",
          "arquivo": "src/Extrato.tsx",
          "linha": 40,
          "trecho": "saldoAte(lancamentos, l)"
        }
      ],
      "condicoes": "Frontend e backend locais, com massa sintética.",
      "nao_verificado": ["Aparelho real do usuário"],
      "desfazer": "Voltar a soma para dentro da linha. Não há mudança no servidor."
    }
  ],
  "sem_recomendacao": [],
  "limites": ["Uma máquina só, com rede e processador reduzidos pelo navegador"]
}
```

| Campo            | Regra                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `comparacao`     | O `--id` de `comparar-tela` ou, com `servidor`, o de `comparar-conjunto`.                    |
| `prioridade`     | `alta`, `media` ou `baixa`.                                                                  |
| `solucao.passos` | Opcional, só um cuidado que o diff não mostra.                                               |
| `evidencias`     | Ao menos uma, nos formatos abaixo.                                                           |
| `imagens`        | Opcional: `{ "antes": "...", "depois": "..." }`, dois arquivos da pasta de evidências.       |
| `relacionados`   | Outro chamado: `{ "achado": "PERF-001", "ordem": "antes" }` (`antes`, `depois`, `qualquer`). |
| `servidor`       | Opcional, quando a correção também muda o servidor. Veja abaixo.                             |
| `comparacao_api` | `--id` das comparações k6 feitas com o novo número de chamadas. Obrigatório se aumentou.     |

O teste de carga só vale completo (5 pares), com a carga entregue e erros dentro do limite da missão. Missão só de tela não tem carga: o chamado sai com o aviso em "Dev precisa avaliar". As mesmas chamadas feitas juntas não pedem novo teste: o chamado diz quantas saem ao mesmo tempo.

## Correção que também muda o servidor

```json
{
  "servidor": {
    "versao": "lote",
    "muda": "Nova rota que devolve os itens de uma vez.",
    "ordem": "antes"
  }
}
```

`versao` é a cópia declarada em `versoes`, diferente da `original`. O servidor só entra no chamado com uma [medição de tela e API juntas](../../qa-performance/references/conjunto.md) `comprovado` e sem reprovação de comportamento, com as duas mudanças e só com a do servidor. `comparar-tela --versao-api` não prova o servidor.

**Caminho mais curto:** rode só o `comparar-conjunto` e ponha o `--id` dele em `comparacao`. Não precisa de `comparar-tela` nem de `telas_inteiras`: o antes e depois do chamado é hoje contra as duas mudanças. Se já houver `comparar-tela`, mantenha-o em `comparacao` e cite a medição conjunta em `telas_inteiras`.

`ordem` diz quando publicar o servidor em relação à tela: `antes`, `depois` ou `qualquer`. `depois` e `qualquer` exigem também um `comparar-tela` com o servidor atual. O chamado traz "Na tela" e "No servidor", com o diff gravado durante a medição. Não escreva o diff nem ponha arquivo extra no chamado.

## Evidências

Cada uma tem `id`, `tipo`, `mostra` e:

- `codigo`: `arquivo` (relativo a uma das `fontes`), `linha` e `trecho` que está nessa linha;
- `busca`: `texto` procurado literalmente nas fontes e `ocorrencias` com **todos** os resultados como `arquivo:linha` (a CLI repete a busca);
- `arquivo`: `arquivo` relativo a `.qa/performance/<produto>/`, como um `causas.md`.

Nos textos não escreva tempos, porcentagens, "vezes" como número medido nem siglas de métrica: o relatório recusa.

## Riscos, respondidos pelo código

Antes de escrever, leia: quem mais usa o que mudou; o que fica guardado e quem limpa; ordem, filtro, arredondamento, totais e texto vazio; permissão por perfil; atrasos que são regra; quantas chamadas simultâneas a API passa a receber.

- Respondido: `nenhum-impacto-encontrado` ou `impacto-confirmado`, com `conclusao`, `descricao` e evidência.
- Em aberto: `possivel-impacto` ou `nao-verificado`, com `pergunta` terminada em "?" (e `motivo` no `nao-verificado`). Só quando o código não responde.

Nunca escreva "sem risco". "Não medimos" não é risco. O que é trabalho do QA vai para `nao_verificado`. Não repita que a tela ficou igual: a CLI já escreve o que comparou.

Resultado de `--ensaio` nunca gera chamado. Ao refazer uma tentativa, ponha a antiga em `substituidas`, com o motivo, como nos [achados de API](../../qa-performance-api/references/achados.md). Só a comparação `comprovado` gera chamado. As demais aparecem sozinhas no relatório como tentativas: não apague as pastas delas.
