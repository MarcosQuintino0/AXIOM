# 2026-12-25-repositorio-axiom · O repositório se chama AXIOM

Estado · Aceita · 2026-12-25

## Contexto

A [decisão do nome](2026-12-25-nome-axiom.md) manteve o endereço antigo do repositório até haver outra decisão. No mesmo dia, o proprietário pediu a troca.

## Decisão

O repositório passa de `MarcosQuintino0/QA-inteligence` para `MarcosQuintino0/AXIOM`. A autorização permanente do `AGENTS.md` acompanha o repositório, que é o mesmo.

- Comandos e links novos usam o endereço novo.
- O painel aceita os dois endereços em referências de PR, porque os dados gravados citam o antigo.
- Documentos históricos mantêm os links antigos, que o GitHub redireciona.

## Consequências

Nenhum outro repositório da conta pode se chamar `QA-inteligence`: isso desligaria o redirecionamento. Branches anteriores a esta mudança precisam trazer a develop antes de usar `npm run integrar`, que confere o endereço do PR.
