# Como manter o código organizado

Comece pelo [mapa de módulos](arquitetura.md). Rode os testes afetados
e `npm run antes-de-enviar` antes do push. Para conferir os controles estáticos,
use `npm run quality`. Não execute a suíte completa da AXIOM localmente.
Aguarde a CI do PR. Após o merge, [confirme o commit](../governanca/desenvolvimento.md)
sem esperar a execução completa da develop.

## O que impede a integração

| Verificação | Regra | Exemplo de correção |
| --- | --- | --- |
| Contratos | TypeScript estrito e testes de compilação em `tests/types/` | Declare a propriedade no contrato responsável e valide a entrada externa. `mission.promtp` deve falhar. |
| Dependências | Sem ciclos em tempo de execução entre fontes locais identificáveis. O núcleo independe dos comandos, das ferramentas, do contexto e das regras específicas. | Passe o resultado para a função que precisa dele. Mova um contrato de uso comum para `src/contracts/`. |
| Fluxo de dados | O ESLint rejeita uso inseguro de `any` e promessas ignoradas em `src` e `scripts` TypeScript. | Receba dados como `unknown`, valide o formato e trate o erro perto da origem. |
| Leitura | Imports ordenados, nomes consistentes e documentação nas funções públicas verificadas pelo ESLint | Explique restrições, efeitos ou o motivo da decisão. A revisão avalia se o texto ajuda. |
| Estrutura | Até 50 linhas por função e 450 por arquivo TypeScript de produção ou scripts, sem brancos e comentários. Profundidade até 3 e complexidade modificada até 12. | Separe validação, transformação e persistência quando tiverem motivos diferentes para mudar. |
| Duplicação | `jscpd` verifica cópias exatas em `src/` e `scripts/` a partir de 12 linhas e 120 tokens, com tolerância zero. | Extraia uma regra comum se os dois usos devem evoluir juntos. |

As regras estruturais e a análise de uso inseguro por tipo estão em
[eslint.quality.mjs](../../eslint.quality.mjs). Testes e exemplos têm checagem
de tipos, formatação e as regras de [eslint.config.mjs](../../eslint.config.mjs).
Os cenários de teste podem ser mais longos para manter a sequência legível.

## Como manter os limites sem exceção

O [registro de limites](../../quality/legacy-limits.json) chegou a zero.
Use `npm run lint:report` para localizar excessos sem aplicar tolerâncias.
O comando `npm run lint` também verifica o registro. A CI usa `QA_BASE_SHA`
para comparar as exceções com a base real do PR. Adicionar uma entrada a um
registro vazio aumenta o limite e bloqueia a integração.

Ao ultrapassar um limite, separe responsabilidades e valide o comportamento
com testes. Uma função que escolhe o próximo trabalho não precisa também
gravar a sessão. Mantenha explícita a ordem entre reserva, execução e gravação
do resultado. Teste a retomada antes e depois de cada uma dessas gravações.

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
