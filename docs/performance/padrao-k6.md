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

O `handleSummary` também escreve no terminal um bloco que começa com "Resumo da medição". O chamado mostra esse trecho do log como origem dos números.

## Projeto de referência

Estes arquivos rodaram no laboratório. Copie a estrutura e troque rotas, campos, usuários e conferências pelos do sistema. `REQUISICOES_POR_SEGUNDO`, `SEGUNDOS_DE_AQUECIMENTO` e `SEGUNDOS_DE_MEDICAO` vêm de `ambiente_k6` na missão, dentro dos `limites`. O arquivo `dados/paginas-de-pedidos.json` é uma lista de números de página, como `[0, 1, 2, 5, 10]`.

```ts
// configuracao/ambiente.ts
/**
 * Endereço, usuários e senha vêm de variáveis de ambiente.
 * Nada disso fica no código, para o mesmo teste rodar em qualquer ambiente.
 */
function obrigatoria(nome: string): string {
  const valor = __ENV[nome];
  if (!valor) throw new Error(`Defina a variável de ambiente ${nome}.`);
  return valor;
}

/** Lê um número inteiro positivo, ou usa o padrão quando a variável não existe. */
export function numero(nome: string, padrao: number): number {
  const valor = Number(__ENV[nome] || padrao);
  if (!Number.isInteger(valor) || valor <= 0) throw new Error(`${nome} precisa ser um inteiro positivo.`);
  return valor;
}

export const ambiente = {
  enderecoDaApi: obrigatoria("ENDERECO_API").replace(/\/+$/, ""),
  senha: obrigatoria("SENHA_API"),
  usuarios: {
    consulta: __ENV.USUARIO_CONSULTA || "consulta",
  },
};

export type Perfil = keyof typeof ambiente.usuarios;
```

```ts
// configuracao/cargas.ts
/** Cargas em requisições por segundo: um sistema lento continua recebendo a mesma pressão. */
import { numero } from "./ambiente.ts";

const REQUISICOES_POR_SEGUNDO = numero("REQUISICOES_POR_SEGUNDO", 20);
const SEGUNDOS_DE_AQUECIMENTO = numero("SEGUNDOS_DE_AQUECIMENTO", 30);
export const SEGUNDOS_DE_MEDICAO = numero("SEGUNDOS_DE_MEDICAO", 60);
// Intervalo para as chamadas do aquecimento terminarem antes de a medição começar.
const SEGUNDOS_DE_INTERVALO = 5;

const cargaConstante = {
  executor: "constant-arrival-rate",
  rate: REQUISICOES_POR_SEGUNDO,
  timeUnit: "1s",
  preAllocatedVUs: 50,
  maxVUs: 200,
  gracefulStop: `${SEGUNDOS_DE_INTERVALO}s`,
};

/** Simula o uso normal, depois de a aplicação aquecer. */
export const cargaNormal = {
  aquecimento: { ...cargaConstante, duration: `${SEGUNDOS_DE_AQUECIMENTO}s` },
  medicao: {
    ...cargaConstante,
    startTime: `${SEGUNDOS_DE_AQUECIMENTO + SEGUNDOS_DE_INTERVALO}s`,
    duration: `${SEGUNDOS_DE_MEDICAO}s`,
  },
};
```

```ts
// configuracao/metas.ts
/** Valores de exemplo. As metas reais precisam ser combinadas com o time. */

// Só a medição conta. O aquecimento tem tempos naturalmente maiores.
// O k6 só calcula uma métrica por cenário quando existe uma meta para ela,
// por isso todas as métricas do resumo precisam aparecer aqui.
function metasDaMedicao(p99EmMs: number) {
  return {
    "http_req_duration{scenario:medicao}": [`p(99)<${p99EmMs}`],
    "http_req_failed{scenario:medicao}": ["rate<0.01"],
    "http_reqs{scenario:medicao}": ["count>0"],
    "checks{scenario:medicao}": ["rate>0.99"],
    // Requisição descartada indica que a carga planejada não foi entregue.
    "dropped_iterations{scenario:medicao}": ["count==0"],
  };
}

export const metas = {
  listarPedidos: metasDaMedicao(500),
};
```

```ts
// apoio/requisicoes.ts
/** Envio das chamadas, nome fixo para as métricas e conferência do conteúdo. */
import http from "k6/http";
import { check } from "k6";
import type { RefinedResponse } from "k6/http";
import { ambiente } from "../configuracao/ambiente.ts";

export type Resposta = RefinedResponse<"text">;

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

/** Envia um JSON sem autenticação, usado apenas para entrar no sistema. */
export function enviar(caminho: string, operacao: string, corpo: unknown) {
  return http.post(`${ambiente.enderecoDaApi}${caminho}`, JSON.stringify(corpo), {
    headers: { "Content-Type": "application/json" },
    responseType: "text",
    tags: { name: operacao, operacao },
  });
}
```

```ts
// apoio/autenticacao.ts
/** Login feito no setup(), para não entrar no tempo da API medida. */
import { ambiente } from "../configuracao/ambiente.ts";
import type { Perfil } from "../configuracao/ambiente.ts";
import { enviar } from "./requisicoes.ts";

/** Devolve o token do usuário do perfil pedido. */
export function fazerLogin(perfil: Perfil): string {
  const resposta = enviar("/login", "fazer-login", {
    usuario: ambiente.usuarios[perfil],
    senha: ambiente.senha,
  });
  // Sem token nenhuma medição vale; melhor parar já no início.
  if (resposta.status !== 200) throw new Error(`Login recusado com status ${resposta.status}.`);
  return resposta.json("token") as string;
}
```

```ts
// apoio/massa.ts
/** Leitura e distribuição dos dados de dados/. */
import exec from "k6/execution";

export const paginasDePedidos: number[] = JSON.parse(open("../dados/paginas-de-pedidos.json"));

/**
 * Percorre a lista em ordem, pela posição da iteração no cenário.
 * Não há sorteio: duas rodadas pedem exatamente a mesma sequência.
 */
export function alternar<Item>(lista: Item[]): Item {
  return lista[exec.scenario.iterationInTest % lista.length];
}
```

```ts
// apoio/resumo.ts
/**
 * Resumo da rodada, só com o cenário de medição.
 * O JSON vai para o caminho de ARQUIVO_RESUMO; o mesmo conteúdo aparece no terminal.
 */
import { SEGUNDOS_DE_MEDICAO } from "../configuracao/cargas.ts";

type Metrica = { values: Record<string, number> };
type Dados = { metrics: Record<string, Metrica | undefined> };

const valores = (dados: Dados, nome: string) => dados.metrics[`${nome}{scenario:medicao}`]?.values ?? {};
const arredondar = (valor: number) => Math.round(valor * 1000) / 1000;

function montarResumo(dados: Dados) {
  const tempo = valores(dados, "http_req_duration");
  const conferencias = valores(dados, "checks");
  const respostas = valores(dados, "http_reqs").count ?? 0;
  // Sem resposta, o tempo não foi medido: fica nulo, nunca zero.
  const medido = (nome: string) => (respostas > 0 ? arredondar(tempo[nome]) : null);
  const totalDeConferencias = (conferencias.passes ?? 0) + (conferencias.fails ?? 0);
  return {
    formato: "k6-resumo-v1",
    cenario: "medicao",
    duracao_medicao_s: SEGUNDOS_DE_MEDICAO,
    respostas,
    // A taxa do k6 divide pelo teste inteiro, inclusive o aquecimento; aqui vale só a medição.
    requisicoes_por_segundo: arredondar(respostas / SEGUNDOS_DE_MEDICAO),
    erros_percentual: respostas > 0 ? arredondar(valores(dados, "http_req_failed").rate * 100) : null,
    conferencias_percentual: totalDeConferencias > 0 ? arredondar(conferencias.rate * 100) : null,
    descartadas: valores(dados, "dropped_iterations").count ?? 0,
    mediana_ms: medido("med"),
    p95_ms: medido("p(95)"),
    p99_ms: medido("p(99)"),
    maximo_ms: medido("max"),
  };
}

function descrever(resumo: ReturnType<typeof montarResumo>): string {
  return [
    "Resumo da medição (sem o aquecimento)",
    `http_reqs ${resumo.respostas} (${resumo.requisicoes_por_segundo}/s)`,
    `http_req_duration med=${resumo.mediana_ms}ms p(95)=${resumo.p95_ms}ms p(99)=${resumo.p99_ms}ms max=${resumo.maximo_ms}ms`,
    `http_req_failed ${resumo.erros_percentual}%`,
    `checks ${resumo.conferencias_percentual}%`,
    `dropped_iterations ${resumo.descartadas}`,
    "",
  ].join("\n");
}

export function handleSummary(dados: Dados) {
  const resumo = montarResumo(dados);
  const saidas: Record<string, string> = { stdout: descrever(resumo) };
  if (__ENV.ARQUIVO_RESUMO) saidas[__ENV.ARQUIVO_RESUMO] = JSON.stringify(resumo, null, 2);
  return saidas;
}
```

```ts
// apis/pedidos.ts
/** Operações de pedidos. Se a rota mudar, a correção é só neste arquivo. */
import { consultar } from "../apoio/requisicoes.ts";

type Paginacao = { pagina: number; tamanho: number };

/** Lista os pedidos visíveis para o usuário conectado. */
export function listarPedidos(token: string, { pagina, tamanho }: Paginacao) {
  return consultar(`/pedidos?page=${pagina}&size=${tamanho}`, {
    operacao: "listar-pedidos",
    token,
    conferencias: {
      // Uma página incompleta exige menos trabalho e faria a API parecer mais rápida.
      "trouxe a página completa": (resposta) => resposta.json("content.#") === tamanho,
    },
  });
}
```

```ts
// testes/listar-pedidos.teste.ts
/**
 * Pergunta: a listagem continua rápida com 100 pedidos por página?
 *
 * Por que importa: é a página mais pesada que a API permite.
 * Massa necessária: pelo menos 500 pedidos na empresa usada no teste.
 * Altera dados: não.
 * Como executar: qa performance medir --teste testes/listar-pedidos.teste.ts --versao original
 */
import { listarPedidos } from "../apis/pedidos.ts";
import { fazerLogin } from "../apoio/autenticacao.ts";
import { alternar, paginasDePedidos } from "../apoio/massa.ts";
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
  listarPedidos(sessao.token, { pagina: alternar(paginasDePedidos), tamanho: PEDIDOS_POR_PAGINA });
}
```

## Automação existente

Quando houver automação de API, aproveite login, payloads e a ordem das chamadas. Escreva scripts k6 novos, porque testes funcionais costumam usar dados fixos.
