# Como manter o código organizado

Comece pelo [mapa de módulos](arquitetura.md). Antes de abrir o PR, rode
`npm run check`. Para iterar durante a mudança, `npm run quality` executa as
verificações estáticas, sem abrir o navegador.

## O que impede a integração

| Verificação | Regra | Exemplo de correção |
| --- | --- | --- |
| Contratos | TypeScript estrito e testes de compilação em `tests/types/` | Declare a propriedade no contrato responsável e valide a entrada externa. `mission.promtp` deve falhar. |
| Dependências | Sem ciclos em tempo de execução entre fontes locais identificáveis. O núcleo independe dos comandos, das ferramentas, do contexto e das regras específicas. | Passe o resultado para a função que precisa dele. Mova um contrato de uso comum para `src/contracts/`. |
| Fluxo de dados | O ESLint rejeita uso inseguro de `any` e promessas ignoradas em `src` e `scripts` TypeScript. | Receba dados como `unknown`, valide o formato e trate o erro perto da origem. |
| Leitura | Imports ordenados, nomes consistentes e documentação nas funções públicas verificadas pelo ESLint | Explique restrições, efeitos ou o motivo da decisão. A revisão avalia se o texto ajuda. |
| Estrutura | Até 50 linhas por função e 450 por arquivo TypeScript de produção ou scripts, sem brancos e comentários. Profundidade até 3 e complexidade modificada até 12. | Separe validação, transformação e persistência quando tiverem motivos diferentes para mudar. |
| Duplicação | `jscpd` verifica cópias exatas em `src/` a partir de 12 linhas e 120 tokens, com tolerância zero. | Extraia uma regra comum se os dois usos devem evoluir juntos. |

As regras estruturais e a análise de uso inseguro por tipo estão em
[eslint.quality.mjs](../../eslint.quality.mjs). Testes e exemplos têm checagem
de tipos, formatação e as regras de [eslint.config.mjs](../../eslint.config.mjs).
Os cenários de teste podem ser mais longos para manter a sequência legível.

## Como reduzir o legado

O [registro de limites](../../quality/legacy-limits.json) guarda apenas excessos
de tamanho, complexidade e profundidade em arquivos antigos de `context`,
`modules` e `tools`. Nenhum arquivo novo desta reorganização recebeu exceção.
O limite de tamanho de arquivo vale para o arquivo inteiro. As demais medidas
usam a função e seu escopo. Ocorrências de profundidade são somadas dentro do
mesmo escopo. Callbacks anônimos são numerados em ordem de origem.

1. Use `npm run lint:report` para localizar excessos pela linha. Esse diagnóstico
   inclui os antigos e por isso pode terminar com código diferente de zero.
2. Se a complexidade de uma função antiga cair de 17 para 14, rode
   `npm run lint:prune` e inclua a redução no PR. Quando a função chegar a 12,
   sua entrada desaparece. O comando recusa novos excessos e aumentos.
3. Execute `npm run check`. No PR, a CI compara o registro ao da revisão base
   usando `QA_BASE_SHA`. A inclusão inicial do registro é a única situação em
   que ainda não há limites anteriores nesse histórico.
4. Ao mover ou renomear uma função com dívida, reduza-a antes. Ao alterar a
   ordem dos callbacks, prefira dar nomes às operações complexas e testá-las
   isoladamente. Uma redução em outra função não compensa uma piora.

## Como revisar uma mudança de arquitetura

Revise a responsabilidade de cada módulo, a utilidade dos nomes, os contratos
de dados e os testes de falha. Examine conversões com `as`, leituras `read<T>`,
supressões e alterações nas regras da CI. Os tipos desaparecem em execução.
Confira também imports dinâmicos calculados, que podem escapar da análise
estática. Uma função curta ainda pode fazer coisas demais.

Como referência, a aplicação das mesmas quatro regras estruturais a `src` e
`scripts` em `79ad481` apontou 281 ocorrências. Na adoção dos controles ficaram
202 em 39 arquivos antigos. A contagem inclui vários blocos da mesma função.
As cinco regras de uso inseguro de `any` apontaram 683 ocorrências na base e
zero na adoção. Essas contagens medem avisos do analisador. Vários avisos podem
ter uma causa comum e a eficácia de descoberta de bugs exige avaliação própria.
