# 0026 · Perfis portáteis de skills

Estado · Proposta · 2026-12-18

## Contexto

As 29 skills ficam em um único catálogo. Quem só investiga produtos recebe também as instruções de manutenção do kit. O encaminhamento “Para desenvolver o próprio QA Intelligence, siga a política do projeto” se repete em 15 SKILL.md de uso, em duas referências de `qa-investigar` e em `qa-evoluir`. Copiar as skills à mão duplicaria o conteúdo e levaria junto as permissões do autor. A autorização permanente de commit, push e integração vale só para o repositório de origem e está em `AGENTS.md`, nas políticas de governança e nas ADRs 0001 e 0002. `qa-desenvolver` repete parte dela sem a conferência do remoto.

## Decisão

O script `scripts/perfis.ts` gera os pacotes a partir da fonte única `skills/` e `docs/` e mantém a classificação: 21 skills de uso, 5 de engenharia (`qa-arquitetura`, `qa-avaliar-skill`, `qa-desenvolver`, `qa-evoluir` e `qa-qualidade`) e 3 restritas de segurança, que ficam fora dos dois pacotes. A geração falha diante de uma skill sem perfil, classificada duas vezes ou ausente.

Cada pacote copia as skills e segue os links locais para os documentos permitidos. `AGENTS.md`, `CONTRIBUTING.md`, `docs/governanca`, `docs/seguranca` e `docs/arquitetura/decisoes` não acompanham nenhum pacote. O perfil de uso também omite `docs/engenharia` e `docs/arquitetura`. Um link para conteúdo excluído vira o rótulo com a marca “(não incluído neste pacote)”, para que a ausência fique explícita.

As frases que dependem da política do autor recebem versões neutras. No perfil de engenharia, `qa-desenvolver` passa a exigir autorização explícita do usuário para commit, push, integração e limpeza de branches, e as exceções “fora do fluxo permitido” deixam de existir. O encaminhamento de `qa-evoluir` aponta para `qa-desenvolver`. No perfil de uso, o encaminhamento à manutenção e a indicação de `qa-desenvolver` em `qa-atualizar` são removidos. Nos dois, a política de segurança passa a ser descrita como fora do pacote.

O gerador recusa o pacote e apaga a saída parcial se restar link local quebrado, frase que concede permissão do autor, reescrita obrigatória de `qa-desenvolver` sem efeito, link em estilo de referência ou HTML, ou se a saída estiver dentro do checkout (resolvendo junções e links simbólicos) ou tiver conteúdo. O `perfil.json` registra o commit lido de `.git` sem executar o Git, o SHA-256 do conjunto de origem, o SHA-256 de cada arquivo gerado, as reescritas aplicadas e os links desvinculados.

## Consequências

Mudança compatível e aditiva (MINOR). Os originais, o `package.json` e o catálogo continuam iguais. Uma nova skill exige classificação explícita no script. Uma edição de `qa-desenvolver` que mude as frases reescritas interrompe a geração até a revisão da regra. O pacote de engenharia não autoriza commit, push nem integração e não leva as ADRs. Essas regras continuam só no repositório de origem. Os testes verificam a rota estática dos pedidos pelas descrições das skills. A simulação dos pedidos com um agente e a comparação de tokens ainda não foram feitas, então nenhuma economia está declarada. Reavaliar a lista de documentos excluídos se aparecerem links desvinculados que façam falta na operação.
