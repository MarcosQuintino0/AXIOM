# Perfis portáteis de skills

Os perfis empacotam as skills para uso fora deste checkout, sem duplicar a fonte. As decisões estão nas ADRs [0026](arquitetura/decisoes/0026-perfis-portateis.md) e [0038](arquitetura/decisoes/0038-fontes-separadas.md).

| Perfil | Fonte | Skills | Finalidade |
| --- | --- | --- | --- |
| `uso` | `skills/` | 22 operacionais | Investigar, planejar, automatizar e reportar QA funcional |
| `engenharia` | `engineering-skills/` | `qa-arquitetura`, `qa-avaliar-skill`, `qa-desenvolver`, `qa-evoluir`, `qa-qualidade` | Desenvolver e avaliar o próprio kit |
| restrito | `skills/` | `qa-performance`, `qa-performance-api`, `qa-performance-tela`, `qa-seguranca`, `qa-seguranca-codigo`, `qa-seguranca-relatorio` | Fora dos dois pacotes |

Cada skill tem um único original. As duas pastas têm a mesma profundidade, então os links relativos de um manual funcionam nas duas e no pacote. Nos pacotes, toda skill fica em `skills/<nome>/SKILL.md`, o caminho que os clientes descobrem.

## Gerar

```bash
npx tsx scripts/perfis.ts --saida PASTA_VAZIA_FORA_DO_CHECKOUT
npx tsx scripts/perfis.ts --saida PASTA --perfil uso
```

Sem `--perfil`, o comando cria `PASTA/uso` e `PASTA/engenharia`. Cada pacote recebe um `README.md` e um `perfil.json` com:

- `source`: o commit lido de `.git` sem executar o Git (`null` quando indisponível), o SHA-256 do conjunto de arquivos de origem e a quantidade deles. O resumo da origem também reflete alterações ainda não registradas;
- `files`: caminho, SHA-256 e tamanho de cada arquivo gerado;
- `relinked`: quantos links tiveram o destino recalculado para o caminho público `skills/<nome>`;
- `unlinked`: os links locais que viraram texto.

O campo `rewrites` deixou de existir, porque o gerador não altera mais o texto.

## Instalar, atualizar e reverter

O pacote mantém `skills/` e `docs/` lado a lado. Gere o perfil numa pasta vazia e copie `skills/`, `docs/` e `perfil.json` para a pasta que o cliente lê no projeto, `.claude/` no Claude Code ou `.agents/` no Codex. Os links continuam válidos porque as duas pastas permanecem irmãs.

Para atualizar, gere em outra pasta vazia e compare `source.digest` e `files` dos dois `perfil.json`. Remova os arquivos listados no manifesto anterior e copie os novos. Para reverter, guarde o pacote anterior e repita a troca no sentido inverso. O gerador nunca escreve numa pasta com conteúdo.

O pacote npm privado conserva as duas pastas e as instruções do checkout. Para instalar apenas o conteúdo do público escolhido, use o perfil portátil correspondente.

## Regras

- `skills/`, `engineering-skills/` e `docs/` são as únicas fontes. O gerador só lê os originais.
- O gerador copia o texto sem reescrever frases. Ele só recalcula o destino de um link quando o caminho público muda, por exemplo de `docs/` para uma skill interna.
- Os pacotes não incluem `AGENTS.md`, `CONTRIBUTING.md`, `engineering-skills/`, `docs/governanca`, `docs/seguranca` nem `docs/arquitetura/decisoes`. O perfil de uso também omite `docs/engenharia` e `docs/arquitetura`.
- Um link para conteúdo excluído vira o rótulo seguido de “(não incluído neste pacote)”.
- O gerador recusa o pacote e apaga a saída parcial quando encontra:
  - nas fontes de uso, inclusive referências e contratos, o nome de uma skill interna ou restrita, “desenvolver a própria AXIOM” (também com o nome antigo) ou “o núcleo”, “política do projeto”, “permissões do projeto”, `AGENTS.md`, `CONTRIBUTING.md` ou `engineering-skills`;
  - em qualquer skill, um link para `AGENTS.md` ou `CONTRIBUTING.md`;
  - em qualquer arquivo do pacote, uma concessão de permissão do autor, inclusive variantes que dispensariam consentimento para operações de Git (lista `FORBIDDEN_GRANTS`);
  - link local quebrado, link em estilo de referência ou HTML, skill sem perfil, skill na pasta errada, skill com dois originais, saída dentro do checkout (inclusive por junção ou link simbólico) ou saída com conteúdo.
- As frases de Git somente leitura e de autorização explícita continuam visíveis nos dois pacotes.

## Limites

- As listas de padrões cobrem variantes conhecidas. Uma paráfrase nova pode escapar e não substitui a revisão humana quando as políticas mudam.
- Os documentos compartilhados alcançados pelos links também passam pelo controle de conteúdo do perfil de uso. Um encaminhamento para uma skill interna interrompe a geração.
- A descoberta nos clientes Codex e Claude, com e sem ponte de instruções, depende do cliente e não é exercitada pelos testes unitários.
