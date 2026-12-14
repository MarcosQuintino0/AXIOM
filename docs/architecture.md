# Arquitetura e limites

A investigação é a primeira entrega de uma plataforma de QA. O modelo que hospeda a skill interpreta a intenção, identifica riscos, cria planos e avalia evidências. O núcleo é local e não depende de uma chave de modelo. A CLI não inicia uma IA sozinha. Nem a aprovação nem a publicação de um bug são decisões do executor.

```mermaid
flowchart LR
  M[Missão] --> A[Agente com skill]
  A --> B[CLI]
  B --> C[Contexto e Git]
  C --> D[Zoho opcional]
  B --> E[Investigação]
  E --> F[Playwright e API]
  E --> G[Planos e evidências]
  G --> H[Relato fechado]
  H --> I[Revisão independente]
  I --> J[Conhecimento exportável]
  C --> K[Impacto e riscos]
  K --> L[Planos e orçamento]
  L --> E
  G --> L
  I --> N[Chamado local]
  N --> O[Reteste]
  O --> P[Regressão permanente]
  O --> Q[Notas de versão]
  K --> Q
  G --> R[Painel]
  C --> S[Grafo versionado]
  S --> K
  S --> T[Diagnóstico com evidências]
  E --> U[Exploração e redução]
  E --> V[Comparação de versões]
  L --> W[Equipe e cotas]
  W --> E
  I --> X[Proposta de melhoria]
  X --> Y[Avaliação cega reservada]
  R --> Z[Central de investigações]
```

## Contratos e composição

Para localizar uma mudança no código, consulte o [mapa de módulos](engenharia/arquitetura.md).

- A missão descreve um produto autorizado. No modo ticket o contrato inclui descrição, critérios de aceite e, opcionalmente, identificador Zoho. No modo explore a instrução delimita a área. Um sintoma ou uma branch podem compor qualquer uma dessas instruções.
- O coletor em src/context aceita até quatro repositórios locais com base e revisão explícitas. Ele limita e ordena excertos por termos e arquivo, sinaliza lacunas e liga testes por nomes. Esses indícios não provam causalidade. O adaptador remoto de leitura está isolado, com simulação em testes.
- O módulo de investigação registra hipóteses, situação das execuções, limites e assinaturas SHA-256 dos planos e resultados. É possível retomar o estado a partir de .qa/state.json. Mudar a missão exige novo diretório. Interrupções depois de uma escrita podem deixar dados parciais no servidor. Restaure a massa com o operador do produto.
- A ferramenta de navegador executa somente a linguagem de passos declarada. Cada invocação abre um Chromium limpo. É possível testar UI, API, CSV e relações entre estados. Uma asserção que falhou difere de um erro técnico. Um passo passado só comprova aquela observação.
- O módulo de revisão lê o contrato report.json, versão 1. A passagem para o revisor omite a causa sugerida, planos e contexto interno. Uma confirmação com referência externa ao replay é necessária para emitir uma regra. O operador decide se a promove a documentação de um produto. A memória entre campanhas cegas é desativada.
- O módulo de ciclo cria o chamado local. O reteste usa as evidências seladas, o validador de regressão compara duas versões e a suíte executa passos declarativos revisados. As notas de versão consultam mudanças e comprovantes de reteste. O painel lê o estado da missão. Veja os [contratos operacionais](plataforma.md). A publicação externa continua desativada.

## Confiança e limites

O operador controla a missão, seus arquivos e os destinos locais. Use perfil de laboratório com dados sintéticos e privilégios mínimos. URLs remotas, PRD, esquemas arbitrários e destinos fora da origem não são suportados. Acesso a serviços externos apenas na leitura Zoho explicitamente configurada. Não exponha integrações de escrita em um ambiente de ensaio. O servidor local ainda pode causar efeitos externos por conta própria, portanto desative e-mail, webhooks, integrações e cobrança reais antes de autorizar uma instância.

A pasta .qa pode conter dados sensíveis, respostas, screenshots, traces, credenciais sintéticas e requisições. Ela não pertence ao Git. Restrinja a leitura e revise manualmente antes de compartilhar. Os hashes detectam edição acidental, não fornecem autenticação contra um administrador do computador. O nome do revisor é uma declaração do operador. O cliente mediado do laboratório é uma restrição de interface. Para isolamento hostil use processos ou máquinas com identidades distintas e sem volumes compartilhados.

## Como avaliar

Congele o código, dados, modelo e tarefas. Um investigador com contexto limpo recebe uma única missão. Registre falhas inclusive de preparo. Guarde a origem da regra e o resultado observado. Só após o fechamento compare o mesmo experimento em instalações novas antes e depois da correção. Um caso em que a asserção falha nas duas versões requer revisão dos valores brutos e da validade do teste. Separe alerta de massa, descoberta funcional, incerteza, duplicação e problema de infraestrutura. A unidade de uma repetição é uma nova sessão, e não outro bug.
