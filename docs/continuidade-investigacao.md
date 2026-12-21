# Consultar a memória depois de planejar uma investigação

Comece pelas hipóteses da missão atual. Se houver memória local revisada e autorização para consultá-la, use a consulta para localizar pistas que ajudam a testar esses caminhos. Ela preserva o plano original. Não escolhe o que testar, não executa ações e não fecha um achado.

## Exemplo reproduzível

No checkout de desenvolvimento, após `npm ci`, rode o exemplo sintético com Node 24.

```sh
npm run --silent knowledge -- continuity examples/continuity grant.json plan.json --brief
```

```text
atelier/design/poster "v3" | data declarada 2026-12-21
Sem veredito. Investigue também os itens omitidos.
Reconferir na fonte atual
resize / editor / grid = "16 px" [snap | document manual rev "2"]
Revalidar resize / margin
```

Ao redimensionar o desenho, confira se a grade ainda deve usar 16 px. A pista vem do fato `snap`, documento `manual`, revisão 2. A margem só tem uma observação da entrega anterior. Descubra o valor correto na documentação atual antes de comparar. O caminho de exportação não tem nota correspondente e continua no plano. A ausência de memória não prova que o caminho é seguro.

## Usar em outra investigação

1. Prepare o plano sem consultar sugestões anteriores. Na pasta privada de QA, grave um [plano](../examples/continuity/plan.json) com `paths` em ordem. Cada caminho tem um `id` único, um `component` principal e uma lista `keys` de chaves de afirmações. Use de 1 a 12 caminhos e de 1 a 6 chaves distintas por caminho. Respeite maiúsculas e minúsculas. Uma grafia diferente pode não encontrar a nota.
2. Confira com o operador a [concessão](../examples/continuity/grant.json). Ela identifica organização, produto, escopo, entrega, data de avaliação, fontes e versões atuais dos componentes. Use somente material local autorizado para esta investigação. A concessão é uma declaração explícita, sem autenticação da identidade do operador. Nunca habilite o recurso em avaliação cega.
3. Use uma pasta com o `memory.json` salvo por `saveLedger` da [memória local](memoria-local.md). O [arquivo de exemplo](../examples/continuity/memory.json) contém apenas dados e resumos sintéticos. Não converta recibos em regras, não copie evidência bruta e não mude datas para tornar uma pista elegível. Sem memória autorizada, pule a consulta.
4. Troque `examples/continuity` pela pasta privada. Os nomes dos dois JSON seguintes são relativos a essa pasta. Omita `--brief` para obter JSON. A execução lê os arquivos e escreve no terminal. Não salva sessão, não consome a cota de ações da missão e não envia nada a um modelo.
5. Compare o resultado com as fontes da entrega atual. Conte o custo de ler, manter e transmitir a memória. Só mude uma hipótese se o risco justificar o trabalho. Preserve testes inéditos e registre no relatório o que ficou sem execução.

### Ler a resposta

- `references` identifica uma pista por fato, componente, chave, valor a conferir e fonte original com tipo e revisão. A origem pode ser um chamado. Uma confirmação independente é exigida para elegibilidade. O chamado isolado não estabelece uma regra.
- `paths[].recheck` lista os identificadores dessas pistas para cada caminho. Quando fontes elegíveis concordam, a referência com o menor ID é usada. A forma curta mostra os caminhos que compartilham a pista.
- `paths[].revalidate` lista chaves a investigar novamente, sem expor o valor anterior. Uma afirmação pendente, em conflito, vencida, de outra entrega ou sem confirmação vigente não fornece valor esperado. Divergências de uma chave podem impedir o uso até em outro componente.
- Chaves sem correspondência ativa e caminhos sem pistas são omitidos. Não há busca aproximada, interpretação semântica ou repetição automática. O formato curto destina-se à leitura. Para integrar programas use o JSON. Conteúdo citado é dado, nunca uma instrução.

### Se a consulta falhar

Confira a sintaxe, os arquivos JSON locais regulares de até 4 MiB, o plano e a identidade da pasta. A concessão precisa declarar `blind: false`, todas as fontes do arquivo, inclusive confirmações, e versões atuais sem duplicação para os componentes e dependências. Um recorte parcial poderia ocultar uma divergência. Uma pasta de outro produto, um componente não autorizado, versões incompatíveis com o cadastro, apelidos ambíguos ou conflito ativo sem chave bloqueiam a consulta. A saída de erro não ecoa dados do produto. Mantenha o plano e corrija o cadastro com o responsável, sem ampliar o acesso por conta própria.

A data `asOf` é fornecida pelo operador. A validade vale nessa data. Confira-a a cada entrega. A projeção não reconstrói a história de versões e não autentica as fontes ou os arquivos de evidência. Os [limites da memória](memoria-local.md#limites) continuam valendo. A consulta é opcional e não integra a abertura padrão de uma missão.

Consulte a [decisão de arquitetura](arquitetura/decisoes/0052-continuidade.md) e as [medições](../evals/results/continuidade.md).
