# 2026-12-25-pacote-e-pasta · O pacote se chama axiom-qa e os dados ficam em ~/.axiom

Estado · Aceita · 2026-12-25

## Contexto

A [decisão do nome](2026-12-25-nome-axiom.md) manteve o pacote `qa-intelligence` e a pasta `~/.qa-intelligence`. O proprietário pediu a troca dos dois, sem quebrar o que já existe.

## Decisão

O pacote passa a se chamar `axiom-qa`. O nome `axiom` já pertence a outro projeto no npm, e um engano na instalação traria código de terceiros.

- Um teste de regressão aprovado guarda o resumo do seu próprio texto. O validador aceita o texto com o nome novo ou com o antigo, e nenhum outro.
- O gerador importa o nome instalado mais perto do projeto de QA. Quem instalou `qa-intelligence` continua recebendo testes com esse nome.

A pasta privada passa a ser `~/.axiom`. Se só existir `~/.qa-intelligence`, a AXIOM continua nela. Nada é movido sozinho.

## Consequências

Para migrar, feche o painel e a fila, renomeie a pasta e deixe o nome antigo como atalho para a nova. O atalho mantém a fila única enquanto houver branches antigas. Ele também mantém os bloqueios de commit, porque cada clone protegido guarda o caminho completo dos ganchos.

Uma regressão antiga guardada dentro do próprio checkout da AXIOM, sem `node_modules` próprio, continua válida, mas precisa do nome antigo instalado para rodar.

Uma versão anterior da AXIOM recusa regressões aprovadas com o nome novo. Variáveis `QA_LAB_HOME`, `AXIOM_HOME` e `QA_PERFORMANCE_HOME` continuam iguais.
