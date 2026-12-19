# 0038 · Fontes separadas para skills de uso e internas

Estado · Proposta · 2026-12-19

## Contexto

A [ADR 0026](0026-perfis-portateis.md) gerava os pacotes a partir de um só catálogo em `skills/`. As cinco skills internas ficavam ao lado das 21 de uso e das 3 restritas. Para limpar o pacote, `scripts/perfis.ts` reescrevia frases por expressões regulares. Uma edição da fonte quebrava a reescrita, e uma paráfrase da mesma orientação passava sem ser detectada.

## Decisão

As cinco skills internas (`qa-arquitetura`, `qa-avaliar-skill`, `qa-desenvolver`, `qa-evoluir` e `qa-qualidade`) passam a ter o original em `engineering-skills/<nome>/SKILL.md`. As 21 de uso e as 3 restritas continuam em `skills/`. As duas pastas têm a mesma profundidade. Cada skill tem um único original, e o catálogo recusa um nome presente nas duas pastas ou uma skill fora da pasta do seu grupo.

`scripts/skill-sources.ts` é o ponto único para localizar as fontes. O validador, o observatório, o catálogo de ferramentas, o laboratório, as lições de engenharia, a verificação de integridade e a verificação de Markdown leem as duas pastas.

O texto de uso não contém mais orientação de manutenção na origem. O gerador deixou de reescrever frases. Ele copia os originais, recalcula apenas os destinos de links quando o caminho público muda e publica toda skill em `skills/<nome>`. A geração é recusada quando:

- uma fonte de uso cita uma skill interna ou restrita, a manutenção do próprio kit, a política do projeto, `AGENTS.md`, `CONTRIBUTING.md` ou `engineering-skills`;
- uma skill aponta para `AGENTS.md` ou `CONTRIBUTING.md`;
- qualquer arquivo concede permissão do autor, em uma das variantes conhecidas.

O `perfil.json` troca `rewrites` por `relinked`.

## Inventário

A base 15defd7 e a entrega mantêm 29 skills: 21 de uso e 3 restritas em `skills/`, e 5 internas em `engineering-skills/`. Não há delta de escopo. A única diferença é a pasta física das internas.

## Consequências

- O pacote npm privado conserva as duas pastas e as instruções do checkout. Para instalar apenas o conteúdo do público escolhido, use o perfil portátil correspondente.
- Os links de documentos para as skills internas passam a apontar para `engineering-skills/`. Os pacotes os recalculam para `skills/`.
- Uma paráfrase inédita de concessão pode escapar das listas. A revisão humana continua necessária quando a política muda.
- A descoberta nos clientes e o uso com e sem ponte de instruções ficam fora dos testes unitários. Eles precisam de verificação manual registrada.
- Impacto na versão: MINOR. O layout dos pacotes e a instalação normal são compatíveis. Integrações que liam `skills/<interna>` diretamente precisam usar `engineering-skills/` ou `scripts/skill-sources.ts`.
