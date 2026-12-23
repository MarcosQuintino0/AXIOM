# 0062 · Suítes de API em português com catálogo de regras

Estado · Aceita · 2026-12-22

## Contexto

As suítes de API geradas misturavam inglês e português, e cada autor repetia a mesma comparação campo a campo. Não havia uma página que ligasse os códigos de regra aos casos, nem um aviso para os códigos sem caso. Suítes já criadas dependem de `src/clients/` e `src/support/`. O núcleo em `tools/core/` tem hash fixo por versão.

## Decisão

- Criar suítes de API novas com `src/clientes/`, `src/suporte/` e specs em português. O gerador identifica o formato pelo arquivo `src/suporte/comparison-writer.ts` e mantém o modelo anterior nas demais. Suítes de tela não mudam.
- Distribuir os [apoios de autoria](../../automacao-api-autoria.md) como código da suíte, em `src/suporte/`, sobre a captura oficial. O núcleo gerenciado fica intacto.
- Criar `qa automation rules` para gerar e conferir o [catálogo de regras](../../automacao-regras.md) a partir de um manifesto. O comando só lê e devolve o texto.
- Reconhecer em `standards check` a fixture local que estende um `test` confiável, por análise estática e um nível de importação. O que foge da forma aceita continua como caso não reconhecido.
- Manter em inglês os contratos lidos por máquina, como `// Clarification:`, `// Ruling:` e os nomes `comparison-*`.

Alternativas descartadas:

- Traduzir ou mover suítes existentes. Mudaria caminhos, hashes e revisões já usados como evidência.
- Guardar o formato no marcador do projeto. Suítes atuais não têm o campo, e uma versão anterior da CLI poderia recusá-lo.
- Colocar os apoios no toolkit. Exigiria uma nova versão do núcleo para um código que a suíte pode ajustar.
- Extrair as regras das specs. Um código sem caso nunca apareceria.

## Consequências

Há dois modelos de spec de API a manter, testados com o mesmo contrato de captura. Os apoios copiados não recebem atualização automática. O build não compila os modelos de `authoring/suite`, que seguem para o pacote como fonte e continuam na verificação de tipos.

Limites. O catálogo mostra mapeamento e não prova que o caso verifica a regra. Os apoios não esperam consistência eventual. Uma prova pendente fica anotada e não reprova o caso. A busca de exposição lê só respostas já recebidas e não substitui teste de segurança.

Rever quando houver uso em suítes reais que mostre apoios sem uso, achados indevidos ou necessidade de atualizar os apoios em conjunto.

Reversão. Voltar `newLayout` ao formato anterior e retirar o comando `rules`. Suítes já criadas em português continuam executáveis, porque não dependem da CLI para rodar.
