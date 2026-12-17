# 0006 · Memória de engenharia e prova de equivalência dos testes

Estado · Aceita · 2026-12-17

## Contexto

Aprendizados sobre construção de skills se perdiam entre relatórios. Uma melhoria aparente pode vir de omitir um caso ou de mudar o denominador. Um segundo leitor também pode custar mais sem corrigir nenhum erro elegível.

## Decisão

Adotar [notas de engenharia](../../../evals/aprendizados/README.md) opcionais, versionadas, com escopo, custo, limite e referência conferível. O relatório contém a medição e o ADR registra decisões duradouras. Manter a [memória do produto](0004-conhecimento.md) privada e a reserva cega isolada.

Usar [comandos de engenharia](../../engenharia/feedback.md) para medir os mesmos casos por braço. A seleção de impacto é observacional. Uma mudança de aprovação ou concorrência padrão depende de evidência própria.

## Consequências

O agente pode recuperar tentativas úteis ou descartadas. A revisão do PR cobre notas, controles negativos e eventual alteração do inventário. Rever a escolha após medir transferência, tempo, estabilidade e falhas perdidas no [EXP-0005](../../../evals/experiments/EXP-0005.md). Até lá, preservar a suíte integral e suspender hipóteses contraditórias.
