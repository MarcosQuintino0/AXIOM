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

Sem `--perfil`, o comando cria `PASTA/uso` e `PASTA/engenharia`. Cada pacote recebe um `README.md` e um `perfil.json` com os arquivos, os SHA-256, os encaminhamentos removidos e os links desvinculados.

## Regras

- Os arquivos em `skills/` e `docs/` são a única fonte. O gerador só lê os originais.
- Os pacotes não incluem `AGENTS.md`, `CONTRIBUTING.md` nem as políticas de governança. Nenhuma permissão do autor acompanha os pacotes.
- O perfil de uso remove o encaminhamento para a manutenção do kit e mantém as regras de Git somente leitura e de autorização explícita.
- O gerador recusa links locais quebrados, skills sem perfil e saídas dentro do checkout ou com conteúdo.
