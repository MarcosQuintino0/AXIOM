---
name: qa-automatizar
description: Projetar, revisar e validar testes permanentes de regressão Playwright a partir de defeitos confirmados e retestes aprovados.
---

# Regressão permanente

Use `bug F1` e `retest F1` para rever o efeito confirmado, a referência do esperado e as versões. Reduza o caso ao menor fluxo que observe o defeito. Prepare dados sintéticos e repetíveis. Prefira alvos estáveis e condições observáveis. Use asserções que demonstrem a preparação e a regra funcional. Termine com a asserção central da regressão.

Registre `title`, `reviewer`, `rationale`, `fixture`, `synthetic` e `steps` em um JSON conforme `docs/ciclo.md`. Revise todo o conteúdo antes de marcar `synthetic: true`. Execute `automate F1 regressao.json` com as duas versões locais acessíveis. O registro `validated` comprova a falha na asserção central da versão defeituosa, aprovação na versão corrigida e geração do arquivo. Revise o teste e use `QA_BASE_URL` para executá-lo com Node na suíte do projeto.
