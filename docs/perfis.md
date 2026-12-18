# Perfis portáteis de skills

Os perfis empacotam as skills para uso fora deste checkout, sem duplicar a fonte. A decisão está na [ADR 0026](arquitetura/decisoes/0026-perfis-portateis.md).

| Perfil | Skills | Finalidade |
| --- | --- | --- |
| `uso` | 21 operacionais | Investigar, planejar, automatizar e reportar QA funcional |
| `engenharia` | `qa-arquitetura`, `qa-avaliar-skill`, `qa-desenvolver`, `qa-evoluir`, `qa-qualidade` | Desenvolver e avaliar o próprio kit |
| restrito | `qa-seguranca`, `qa-seguranca-codigo`, `qa-seguranca-relatorio` | Fora dos dois pacotes |

## Gerar

```bash
npx tsx scripts/perfis.ts --saida PASTA_VAZIA_FORA_DO_CHECKOUT
npx tsx scripts/perfis.ts --saida PASTA --perfil uso
```

Sem `--perfil`, o comando cria `PASTA/uso` e `PASTA/engenharia`. Cada pacote recebe um `README.md` e um `perfil.json` com:

- `source`: o commit lido de `.git` sem executar o Git (`null` quando indisponível), o SHA-256 do conjunto de arquivos de origem e a quantidade deles. O resumo da origem também reflete alterações ainda não registradas;
- `files`: caminho, SHA-256 e tamanho de cada arquivo gerado;
- `rewrites`: quantas vezes cada reescrita foi aplicada;
- `unlinked`: os links locais que viraram texto.

## Regras

- Os arquivos em `skills/` e `docs/` são a única fonte. O gerador só lê os originais.
- Os pacotes não incluem `AGENTS.md`, `CONTRIBUTING.md`, `docs/governanca`, `docs/seguranca` nem `docs/arquitetura/decisoes`. O perfil de uso também omite `docs/engenharia` e `docs/arquitetura`.
- Um link para conteúdo excluído vira o rótulo seguido de “(não incluído neste pacote)”.
- Frases que dependem da política do autor recebem uma versão neutra. No perfil de engenharia, `qa-desenvolver` passa a exigir autorização explícita do usuário para commit, push, integração e limpeza de branches. A referência à manutenção em `qa-evoluir` aponta para `qa-desenvolver`. No perfil de uso, o encaminhamento para a manutenção do kit é removido. Nos dois, a menção à política de segurança diz que essas missões ficam fora do pacote.
- O gerador recusa o pacote e apaga a saída parcial quando encontra link local quebrado, frase que concede permissão do autor (lista `FORBIDDEN_GRANTS` do script), reescrita obrigatória de `qa-desenvolver` que não se aplicou mais, link em estilo de referência ou HTML, skill sem perfil, saída dentro do checkout (inclusive por junção ou link simbólico) ou saída com conteúdo.
- As frases de Git somente leitura e de autorização explícita continuam visíveis nos dois pacotes.

O contrato JSON de qa-desenvolver também recebe uma regra de autorização explícita. A fonte no checkout mantém o fluxo próprio. A lista de frases detectadas não substitui a revisão humana quando as políticas mudam.
