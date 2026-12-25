# 2026-12-25-nome-axiom · AXIOM é o nome do projeto

Estado · Aceita · 2026-12-25

## Contexto

O projeto se chamava QA Intelligence, e AXIOM era só o painel local. O proprietário decidiu que o projeto inteiro se chama AXIOM. O nome antigo também aparece em identificadores que suítes geradas, dados gravados e outras sessões já usam.

## Decisão

Telas, relatórios, mensagens, skills e documentos vigentes usam AXIOM, no feminino: "a AXIOM". Quando for preciso separar, escreva "painel AXIOM" para o [painel local](../../axiom.md).

O nome antigo permanece apenas nestes casos:

| Onde | Motivo |
| --- | --- |
| Pacote npm `qa-intelligence` | Suítes já geradas importam `qa-intelligence/regression` e `qa-intelligence/cleanup-summary`. |
| Pasta `~/.qa-intelligence` | Guarda a fila do laboratório, o histórico do painel e as hipóteses de performance. Duas pastas dividiriam a fila entre sessões. |
| Repositório `MarcosQuintino0/QA-inteligence` | Links, verificações de remoto e a autorização do `AGENTS.md` dependem do endereço real. |
| Verificação dos perfis portáteis | Recusa a orientação de manutenção escrita com o nome novo ou com o antigo. |
| Histórico: entradas antigas do `CHANGELOG.md`, ADRs numerados, os resultados e experimentos em `evals/`, `quality/integrity-reviews/` e o prompt da fase 3.4 | Registram o que foi feito e medido na época. |

A skill `qa-inteligencia` e os arquivos `intelligence` tratam da inteligência de cobertura e risco. O prefixo `qa-` indica a área de QA. Nenhum deles vem da marca antiga.

## Consequências

Nada precisa ser migrado. Trocar o pacote, a pasta ou o endereço do repositório exige outra decisão do proprietário, com leitura do nome anterior.
