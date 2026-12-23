# Padrão do código k6

## Onde o código fica

O usuário indica a pasta. A ferramenta não escolhe local por conta própria em projetos reais.

- Sem pasta no pedido, pergunte uma vez, antes de criar qualquer arquivo, e registre em `pasta_k6` na missão.
- Se a pasta já tiver um projeto k6, siga a organização dela e mostre a diferença antes de sobrescrever.
- Se a pasta estiver dentro do backend analisado, avise e peça outra, porque o produto é somente leitura. O campo `pasta_k6_dentro_do_produto` registra a confirmação de quem mantém a escolha depois do aviso. Ele permite apenas os arquivos k6 nessa pasta, nunca alterar o código do produto.
- Indicar a pasta não autoriza commit nem push.

Medições, logs e relatórios ficam em `.qa/performance/<produto>/`.

## Organização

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

```ts
// apoio/resumo.ts
import { SEGUNDOS_DE_MEDICAO } from "../configuracao/cargas.ts";

type Metrica = { values: Record<string, number> };
type Dados = { metrics: Record<string, Metrica | undefined> };

const valores = (dados: Dados, nome: string) =>
  dados.metrics[`${nome}{scenario:medicao}`]?.values ?? {};

export function handleSummary(dados: Dados) {
  const tempo = valores(dados, "http_req_duration");
  const conferencias = valores(dados, "checks");
  const respostas = valores(dados, "http_reqs").count ?? 0;
  const resumo = {
    formato: "k6-resumo-v1",
    cenario: "medicao",
    respostas,
    // A taxa do k6 inclui o aquecimento; aqui vale só a medição.
    requisicoes_por_segundo: respostas / SEGUNDOS_DE_MEDICAO,
    erros_percentual: valores(dados, "http_req_failed").rate * 100,
    conferencias_percentual: conferencias.rate === undefined ? null : conferencias.rate * 100,
    descartadas: valores(dados, "dropped_iterations").count ?? 0,
    mediana_ms: tempo.med,
    p95_ms: tempo["p(95)"],
    p99_ms: tempo["p(99)"],
    maximo_ms: tempo.max,
  };
  return { [__ENV.ARQUIVO_RESUMO]: JSON.stringify(resumo) };
}
```

## Exemplos

```ts
/**
 * Pergunta: a listagem continua rápida com 100 pedidos por página?
 *
 * Por que importa: é a página mais pesada que a API permite.
 * Massa necessária: pelo menos 100 pedidos na empresa usada no teste.
 * Altera dados: não.
 * Como executar: qa performance medir --teste testes/listar-pedidos.teste.ts
 */
import { fazerLogin } from "../apoio/autenticacao.ts";
import { listarPedidos } from "../apis/pedidos.ts";
import { cargaNormal } from "../configuracao/cargas.ts";
import { metas } from "../configuracao/metas.ts";

export { handleSummary } from "../apoio/resumo.ts";

const PEDIDOS_POR_PAGINA = 100;

export const options = {
  scenarios: cargaNormal,
  thresholds: metas.listarPedidos,
  // O k6 não mostra o p99 por padrão.
  summaryTrendStats: ["med", "p(95)", "p(99)", "max"],
};

export function setup() {
  return { token: fazerLogin("consulta") };
}

export default function (sessao: { token: string }) {
  listarPedidos(sessao.token, { pagina: 0, tamanho: PEDIDOS_POR_PAGINA });
}
```

```ts
// apis/pedidos.ts
import { consultar } from "../apoio/requisicoes.ts";

type Paginacao = { pagina: number; tamanho: number };

/** Lista os pedidos visíveis para o usuário conectado. */
export function listarPedidos(token: string, { pagina, tamanho }: Paginacao) {
  return consultar(`/orders?page=${pagina}&size=${tamanho}`, {
    operacao: "listar-pedidos",
    token,
    // Uma página incompleta exige menos trabalho e faria a API parecer mais rápida.
    conferencias: {
      "trouxe a página completa": (resposta) =>
        resposta.json("content.#") === tamanho,
    },
  });
}
```

```ts
// apoio/requisicoes.ts
import http from "k6/http";
import { check } from "k6";
import type { RefinedResponse } from "k6/http";
import { ambiente } from "../configuracao/ambiente.ts";

type Resposta = RefinedResponse<"text">;

type Consulta = {
  operacao: string;
  token: string;
  conferencias: Record<string, (resposta: Resposta) => boolean>;
};

/** Consulta a API e confere se a resposta é válida para a medição. */
export function consultar(caminho: string, consulta: Consulta) {
  const resposta = http.get(`${ambiente.enderecoDaApi}${caminho}`, {
    headers: { Authorization: `Bearer ${consulta.token}` },
    responseType: "text",
    // O mesmo nome para todas as páginas e IDs mantém as métricas agrupadas.
    tags: { name: consulta.operacao, operacao: consulta.operacao },
  });

  const respondeu = check(resposta, {
    "respondeu com status 200": ({ status }) => status === 200,
  });

  // Uma resposta de erro pode não ser JSON e interromperia as demais conferências.
  if (respondeu) check(resposta, consulta.conferencias);
  return resposta;
}
```

```ts
// configuracao/cargas.ts
const REQUISICOES_POR_SEGUNDO = 20;

const cargaConstante = {
  executor: "constant-arrival-rate",
  rate: REQUISICOES_POR_SEGUNDO,
  timeUnit: "1s",
  preAllocatedVUs: 50,
  maxVUs: 200,
};

/** Simula o uso normal, depois de a aplicação aquecer. */
export const SEGUNDOS_DE_MEDICAO = 60;

export const cargaNormal = {
  aquecimento: { ...cargaConstante, duration: "30s" },
  medicao: { ...cargaConstante, startTime: "35s", duration: `${SEGUNDOS_DE_MEDICAO}s` },
};
```

```ts
// configuracao/metas.ts
/** Valores de exemplo. As metas reais precisam ser combinadas com o time. */
export const metas = {
  listarPedidos: {
    // Só a medição conta. O aquecimento tem tempos naturalmente maiores.
    "http_req_duration{scenario:medicao}": ["p(99)<500"],
    "http_req_failed{scenario:medicao}": ["rate<0.01"],
    "http_reqs{scenario:medicao}": ["count>0"],
    "checks{scenario:medicao}": ["rate>0.99"],
    // Requisição descartada indica que a carga planejada não foi entregue.
    "dropped_iterations{scenario:medicao}": ["count==0"],
  },
};
```

A taxa e a duração ficam dentro dos `limites` da missão.

## Automação existente

Quando houver automação de API, aproveite login, payloads e a ordem das chamadas. Escreva scripts k6 novos, porque testes funcionais costumam usar dados fixos.
