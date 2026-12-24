# 0069 · Design system da AXIOM

Estado · Aceita · 2026-12-23

## Contexto

O painel da [AXIOM](0068-axiom.md) nasceu com estilos em um único bloco. O mesmo verde indicava marca, seleção e teste aprovado. Investigações, Agentes e Relatórios mostravam a mesma lista. Sem regras escritas, cada tela nova tenderia a criar cores e peças próprias.

Alternativas descartadas:

- Manter só um documento. Ele se afasta do código sem que ninguém perceba.
- Adotar uma biblioteca de componentes com framework. Traz dependências e uma etapa de build para um painel renderizado no servidor, sem ganho proporcional.
- Carregar fontes de um serviço externo. O painel é local e não deve acessar a internet para ser exibido.

## Decisão

- `src/modules/axiom/design/tokens.ts` é a fonte única de cores, tipografia, espaços e cantos.
- As telas usam as peças de `src/modules/axiom/design/` e não escrevem valores visuais.
- O [design system](../../design-system.md) documenta quando usar cada valor e peça. Um teste compara as tabelas com os tokens, mede o contraste nos dois temas e reprova cores escritas fora da fonte única.
- As fontes Hanken Grotesk e JetBrains Mono ficam no pacote, com a licença OFL, e são servidas pelo próprio painel. A política de segurança libera fontes somente da mesma origem.

## Consequências

Mudança visual e de organização das telas, compatível, com impacto MINOR. As rotas, as operações, o perfil e o diário continuam iguais. O pacote cresce cerca de 60 KB com as fontes. Mudar uma cor exige alterar código e documento no mesmo PR. Para reverter, desfaça o PR. Nenhum dado local é convertido.
