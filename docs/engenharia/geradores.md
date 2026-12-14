# Geradores do QA Intelligence

Antes de criar uma ferramenta, consulte o [catálogo](ferramentas.md) com
`npm run tools -- list --capability reporting` ou outra capacidade pertinente.
Ao finalizar a implementação, registre os contratos em `quality/tools/` e
valide com `npm run tools:check` antes de referenciar o ID em uma skill.


Os comandos criam rascunhos no checkout de desenvolvimento do QA Intelligence.
Use a raiz do repositório com as dependências instaladas. Confira o
[mapa de módulos](arquitetura.md) e procure uma capacidade existente que
possa ser reutilizada antes de criar outra.

## Escolha o componente

| Pedido | Exemplo | Entrada principal criada |
| --- | --- | --- |
| Orientar um agente | `npm run create:skill -- qa-jornada` | `skills/qa-jornada/SKILL.md` |
| Disponibilizar uma operação reutilizável | `npm run create:tool -- state-comparator` | `src/tools/state-comparator.ts` |
| Implementar uma regra de QA | `npm run create:module -- knowledge` | `src/modules/knowledge.ts` |
| Adaptar uma fonte externa | `npm run create:integration -- confluence` | `src/context/integrations/confluence.ts` |

O nome deve começar por letra minúscula, ter até 63 caracteres e usar somente
letras ASCII minúsculas, números e hífens simples entre partes. Para uma skill
use o prefixo `qa-` seguido de uma letra. Nomes de dispositivos reservados
pelo Windows são recusados. Cada comando recebe exatamente um nome.

## Do rascunho à entrega

O comando lista os arquivos criados. **O teste inicial da entrega falha de
propósito**. O rascunho bloqueia a execução bem-sucedida até que o comportamento
seja implementado e verificado. O gerador preserva a CLI e as integrações
existentes, sem conectar serviços ou publicar resultados.

### Ferramenta, módulo ou integração

1. Ajuste a entrada, a saída e a validação de dados do arquivo TypeScript. O
   ponto de partida exige produto e tarefa. O resultado distingue execução
   bloqueada de conclusão com evidência vinculada ao produto.
2. Substitua o retorno de rascunho por uma regra real. Para integrações,
   passe o provedor como dependência e use uma resposta sintética nos testes.
3. Adapte o teste criado em `tests/unit/` ou, para integrações, em
   `tests/integration/`. Verifique o valor esperado, um contraexemplo e a
   ausência de dados. Atualize a página em `docs/engenharia/componentes/`.
4. Exponha a operação apenas aos consumidores que a exigem. Antes de
   compartilhá-la, descreva versão, entradas, saídas, dependências, efeitos e
   quem mantém a compatibilidade.

### Skill

1. Escreva instruções específicas em `SKILL.md`. Descreva o pedido de ativação,
   a habilidade vizinha e o limite de atuação. Preserve as restrições de QA.
2. Ajuste finalidade, ferramentas, limites e indicador em
   `contracts/capabilities.json`. Defina entrada e saída em
   `contracts/input.schema.json` e `contracts/output.schema.json`.
3. Especialize os três exemplos de `evals/skills/<nome>/cases.json` e acrescente
   um caso positivo verificável. O caso inicial de comportamento mostra como
   recusar uma tarefa sem autorização. Preserve esse limite e valide a decisão
   também em `tests/contracts/skill-<nome>.test.ts`.
4. Remova o marcador depois de terminar a definição. Use
   `npm run validar:skills` e confira o encaminhamento a outra skill.
   Os exemplos públicos são de desenvolvimento e ficam separados da avaliação
   cega. A validação estrutural não mede comportamento de um modelo.

## Verificar e recuperar

Por exemplo, depois de implementar a ferramenta, rode
`node --import tsx --test tests/unit/tool-state-comparator.test.ts`. Antes do
PR, use `npm run check` e confira o diff, as referências e os arquivos novos.

O gerador confere a identidade do pacote, conflitos de nome, arquivos
existentes, diretórios parciais de skills e links nos destinos antes de
escrever. A criação usa exclusividade. Em erro de escrita, tenta desfazer
apenas os arquivos e diretórios criados na chamada. Depois de uma interrupção
brusca, examine os arquivos remanescentes antes de continuar. Evite operações
simultâneas sobre a mesma área. Uma nova chamada nunca substitui o rascunho.
