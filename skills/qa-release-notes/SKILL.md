---
name: qa-release-notes
description: Elaborar notas de versão locais com mudanças Git e efeitos verificáveis.
---

Use impact na missão autorizada e identifique o intervalo de commits de cada projeto. Execute release para inspeção técnica inicial. Leia os diffs, o chamado, os resultados disponíveis e as limitações. Verifique o efeito perceptível para o usuário. Não apresente um pedido ou um achado em aberto como correção.

Prepare JSON com version e entries. Cada entrada tem type (new, changed ou fixed), text em linguagem do usuário e changes com IDs presentes em impact. Em fixed informe finding (por exemplo F1). A correção exige revisão confirmada e reteste íntegro aprovado para a versão indicada. Não exponha nomes internos de clientes, dados pessoais, credenciais nem hipóteses de causa nos textos públicos.

Execute release ARQUIVO. Confira .qa/release.md e .qa/release.json. Separe o texto para usuários do apêndice técnico. Mantenha o status de rascunho local e destaque lacunas. Não publique externamente.
