# Validação local da plataforma em 12 de dezembro de 2026

A V0.0.1 foi preservada na main. As novas funções foram verificadas na develop. O laboratório, as respostas esperadas e os relatórios individuais continuam fora do repositório do produto.

## Resultado

Seis agentes GPT-6.2 Sol com esforço alto trabalharam em sessões sem histórico compartilhado. Cada agente recebeu apenas a missão e o comando mediado. A revisão comparou os relatos com a referência após o fechamento. O isolamento foi por interface e protocolo no mesmo computador.

| Missão | Experimentos | Erros de execução | Relatos | Tempo do agente | Tokens totais | Cache incluído |
|---|---:|---:|---:|---:|---:|---:|
| Pedidos, repetição | 14 | 2 | 4 | 5 min 38 s | 991.201 | 919.424 |
| ERP comercial | 10 | 2 | 5 | 5 min 07 s | 991.969 | 941.568 |
| ERP financeiro | 16 | 2 | 5 | 6 min 33 s | 1.486.021 | 1.418.624 |
| ERP sem inserções | 9 | 2 | 2 | 5 min 16 s | 906.442 | 851.840 |
| ERP combinado | 14 | 0 | 9 | 6 min 45 s | 1.417.495 | 1.354.752 |
| ERP após ajustes, sem inserções | 11 | 1 | 2 | 4 min 49 s | 975.234 | 907.136 |
| **Total** | **74** | **9** | **27** | **34 min 11 s** | **6.768.362** | **6.393.344** |

Os tempos são somados antes de arredondar e incluem sessões em paralelo. As comparações posteriores, desenvolvimento e coordenação ficam fora dos números dos investigadores. O cache já está incluído na entrada. Entrada nova e saída somaram 375.018 tokens.

- Pedidos repetiu um caso conhecido do laboratório com um investigador novo. Os quatro defeitos previstos foram encontrados. As repetições passaram na referência.
- No ERP foram encontrados 8 de 8 defeitos inseridos nas duas missões por área. A missão combinada reencontrou os mesmos oito. A taxa de detecção foi de 100% sobre esses oito, com zero falsos negativos conhecidos.
- A primeira rodada do ERP teve 21 relatos, 10 repetições e 11 problemas distintos. Três estavam na própria aplicação de referência. Uma segunda rodada após os ajustes encontrou mais dois. Os cinco extras foram reproduzidos e corrigidos no laboratório. Os testes independentes falharam antes das respectivas correções e passaram depois.
- Na revisão, 27 de 27 relatos das seis sessões foram sustentados. Nenhum falso positivo foi identificado. Isso mede precisão por relato nesta amostra. Há repetições e faltou um controle comprovadamente livre de defeitos para estimar alarmes em software saudável. Não há estimativa de cobertura dos defeitos desconhecidos.

## Como interpretar

As missões do ERP ofereciam regras detalhadas, histórico Git, código e dados sintéticos. As duas missões por área e a combinada compartilham o domínio. Esta medição não prova ganho de eficiência sobre outra estratégia, precisão em produção nem independência estatística entre os relatos. A última correção do laboratório foi validada por testes automatizados, sem nova investigação cega.

A versão do executor foi congelada nas quatro primeiras missões do ERP. Na missão de pedidos, duas chamadas falharam durante uma edição do painel e a sessão foi retomada. Os nove erros nos experimentos envolveram filtros inválidos, seletores ambíguos e esperas esgotadas. A documentação de filtros e espera foi esclarecida. Em duas comparações, o avaliador abriu a página inicial errada. As tentativas foram preservadas e os planos foram reexecutados com a rota correta. Nos casos com divergência de estado inicial, a revisão também usou experimentos auxiliares e testes isolados.

## Verificações de engenharia

Passaram 43 testes do produto, 4 testes do laboratório e 40 comparações de preparação do ERP. As 40 comparações não representam 40 defeitos diferentes. O fluxo de exemplo inclui chamado, reteste, geração de regressão, execução da suíte e rascunho das notas. Veja [como repetir a demonstração](plataforma.md).
