# Arquitetura e separação dos produtos

[Voltar ao índice](README.md)

**Decisão de produto.** Compartilhar o código das skills, técnicas e ferramentas. Manter o conhecimento particular de cada produto separado, inclusive quando dois produtos têm o mesmo nome. Uma skill pode usar várias ferramentas e uma ferramenta pode servir a várias skills.

## Desenho conceitual

```mermaid
flowchart TD
    U["Pedido do usuário"] --> S["Skills e agentes"]
    S --> T["Ferramentas compartilhadas"]
    T --> C["Consulta de conhecimento"]
    T --> E["Execução no laboratório autorizado"]
    C --> P{"Produto e versão da missão"}
    P -->|"Missão A"| A["Aurora · Gestão · ERP"]
    P -->|"Missão B"| B["Horizonte · Gestão · Assinaturas"]
    P -->|"Missão C"| D["Aurora · Clínica · Agenda"]
    F["Conectores de leitura"] --> I["Coleta restrita ao produto selecionado"]
    I --> P
    E --> R["Evidências da missão"]
    R --> V["Revisão independente"]
    V --> L["Aprendizado candidato do produto"]
    L --> P
```

As saídas do seletor ilustram missões diferentes. Em cada missão, o agente só consulta o produto e as fontes autorizadas. Uma avaliação cega usa somente o material da própria missão, sem consultar ou alimentar a memória persistente.

### A mesma palavra pode exigir três testes diferentes

| Organização e produto | Pergunta sobre cancelamento | Efeito que interessa ao QA |
|---|---|---|
| Aurora · Gestão | A venda já gerou comissão paga? | Reposição do estoque e compensação no período correto |
| Horizonte · Gestão | A assinatura já foi paga? | Acesso até o fim do ciclo e interrupção da renovação |
| Aurora · Clínica | Há fila de espera para a consulta? | Reserva temporária ou disponibilidade imediata da vaga |

O nome “Gestão”, a palavra “cancelamento” ou a versão “4.8” seriam insuficientes para escolher a base. O [índice existente](../../src/context/intelligence-store.mjs) e a [biblioteca de regras](../../src/modules/library.mjs) usam o identificador de projeto informado na missão. Se dois produtos reutilizarem o mesmo valor no mesmo diretório compartilhado, eles apontam para a mesma pasta.

## Ideias em aberto

- [ ] **ARQ-01 · Identidade estável.** Um catálogo associa organização e produto a identificadores permanentes. Renomear o produto preserva seu histórico. Identidade ambígua exige esclarecimento antes da consulta. Bases antigas de origem incerta permanecem separadas até confirmação.
- [ ] **ARQ-02 · Produto com vários componentes.** Frontend, backend, aplicativo e serviço de relatórios podem pertencer ao mesmo produto. A versão de uma entrega pode reunir revisões diferentes desses componentes. Uma biblioteca usada por dois produtos teria vínculos explícitos e independentes.
- [ ] **ARQ-03 · Memória separada.** A hipótese de armazenamento é um catálogo mínimo e, fora do Git e dos produtos, uma pasta por organização e produto. Cada produto teria seu SQLite, índices, grafo, histórico, configurações, cache e relatórios. Cada missão manteria sua própria área de evidências. O isolamento também precisa valer nas buscas, exportações, consultas simultâneas e resumos de agentes.
- [ ] **ARQ-04 · Núcleo reutilizável.** Uma opção é manter módulos no Node.js atual, separando cadastro, conectores, conhecimento, execução, relatórios e aprendizado. A CLI e uma eventual interface MCP usariam as mesmas operações e limites. Um novo conector não deveria exigir reescrever as skills.

## Fronteiras do conhecimento

| Alcance | Exemplo | Como pode circular |
|---|---|---|
| Missão | E14 mostrou um saldo inesperado | Fica como observação até a revisão |
| Produto | O ERP compensa comissões pagas no mês seguinte | Exige fonte, escopo e versão do ERP |
| Universal | Ao desfazer uma operação, confira se houve fechamento de período | Padrão abstrato revisado, com exemplo sintético e sem dados da empresa |

Uma regra particular não vira regra universal por repetição. O padrão compartilhado levanta uma pergunta. A resposta depende das fontes de cada produto.
