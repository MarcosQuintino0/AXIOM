# Padrão do código k6

## Onde o código fica

O usuário indica a pasta. A ferramenta não escolhe local por conta própria em projetos reais.

- Sem pasta no pedido, pergunte uma vez, antes de criar qualquer arquivo, e registre em `pasta_k6` na missão.
- Se a pasta já tiver um projeto k6, siga a organização dela e mostre a diferença antes de sobrescrever.
- Se a pasta estiver dentro do backend analisado, avise e peça outra, porque o produto é somente leitura. O campo `pasta_k6_dentro_do_produto` registra a confirmação de quem mantém a escolha depois do aviso. Ele permite apenas os arquivos k6 nessa pasta, nunca alterar o código do produto.
- Indicar a pasta não autoriza commit nem push.

Medições, logs e relatórios ficam em `.qa/performance/<produto>/`.

## Organização

`qa performance esqueleto-k6 --missao missao.json` cria, na `pasta_k6` da missão, os arquivos abaixo sem sobrescrever nenhum. `--pasta DIR` escolhe outra pasta. Dentro do produto, só com `pasta_k6_dentro_do_produto: true`, depois de avisar e receber a confirmação. Depois troque rotas, campos e conferências pelos do sistema.

```text
<pasta indicada>/
├── README.md                como instalar, executar e criar um teste
├── configuracao/
│   ├── ambiente.ts          endereço e usuários vindos de variáveis de ambiente
│   ├── cargas.ts            carga leve, normal, em degraus e pico
│   └── metas.ts             tempo e erro aceitos em cada API
├── apoio/
│   ├── autenticacao.ts      login
│   ├── requisicoes.ts       envio, identificação e conferência
│   ├── massa.ts             leitura e distribuição dos dados
│   └── resumo.ts            resumo da medição lido pela CLI
├── apis/                    uma função para cada operação
├── testes/                  um arquivo para cada pergunta
└── dados/                   somente dados sintéticos
```

## Regras

**Idioma e leitura**

1. Arquivos, funções, variáveis, mensagens e comentários em português. Ficam em inglês os nomes exigidos pelo k6 (`options`, `setup`, `scenarios`), os campos da API e termos usuais, como `token` e `status`.
2. Nomes dizem a intenção: `listarPedidos`, não `getData`. Código sem acentos, textos com acentos.
3. Funções curtas, com uma responsabilidade. Nada de abstração "para o futuro".
4. Comentário explica por que algo existe.

**Manutenção**

5. Um teste responde a uma pergunta, descrita no cabeçalho.
6. Testes não montam URL nem header. Se a rota mudar, a correção é em um arquivo de `apis/`.
7. Cargas e metas ficam em `configuracao/`, sem números soltos nos testes.
8. O `README.md` tem uma tabela com cada teste, o que ele responde e se altera dados.

**Medição**

9. Toda operação tem um nome fixo, senão cada ID vira uma métrica.
10. Toda resposta tem o conteúdo conferido. Erro rápido não conta como resposta rápida.
11. A carga usa requisições por segundo. Com usuários fixos, um sistema lento recebe menos carga e parece melhor.
12. O aquecimento fica separado da medição, no cenário `aquecimento`. A medição fica no cenário `medicao`.
13. O login acontece no `setup()`, exceto no teste do próprio login.
14. Sem senha, token ou ID no código. Sorteios usam uma semente registrada.
15. Teste que grava usa dados próprios e exige restauração entre rodadas.
16. A versão do k6 é fixa e aparece no resultado.

## O que a CLI exige

A CLI roda o k6 em contêiner, com a pasta indicada somente para leitura.

- Ela define `ENDERECO_API` e `ARQUIVO_RESUMO`. As demais variáveis vêm de `ambiente_k6`, e os segredos, de `segredos_k6`.
- O projeto grava em `ARQUIVO_RESUMO` um JSON `k6-resumo-v1`, só do cenário `medicao`. Métrica ausente é erro, nunca zero.
- Cada teste exporta o `handleSummary` e tem meta para cada métrica do resumo, porque o k6 só calcula a métrica do cenário quando há meta.
- O `summaryTrendStats` inclui `med`, `p(95)`, `p(99)` e `max`.

Campos do resumo: `formato`, `cenario`, `respostas`, `requisicoes_por_segundo`, `erros_percentual`, `conferencias_percentual` (pode ser `null`), `descartadas`, `mediana_ms`, `p95_ms`, `p99_ms` e `maximo_ms`.

O `handleSummary` também escreve no terminal um bloco que começa com "Resumo da medição". O chamado mostra esse trecho do log como origem dos números.

## Projeto de referência

Os arquivos prontos, que rodaram no laboratório, estão em [esqueleto-k6.md](esqueleto-k6.md). Grave cada bloco no caminho da primeira linha, sem sobrescrever o que já existir, e troque rotas, campos, usuários e conferências pelos do sistema. `REQUISICOES_POR_SEGUNDO`, `SEGUNDOS_DE_AQUECIMENTO` e `SEGUNDOS_DE_MEDICAO` vêm de `ambiente_k6` na missão, dentro dos `limites`.

## Automação existente

Quando houver automação de API, aproveite login, payloads e a ordem das chamadas. Escreva scripts k6 novos, porque testes funcionais costumam usar dados fixos.
