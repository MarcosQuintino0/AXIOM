# Memória de engenharia

Uma nota responde a uma pergunta de desenvolvimento. Ela pode registrar uma perda. Preserve os números e limites da fonte. Leia o [ADR 0006](../../docs/arquitetura/decisoes/0006-aprendizados.md) e o [protocolo de uso](../../docs/engenharia/feedback.md).

## Como contribuir

Copie [APR-0001](APR-0001.md) para `AAAA-MM-DD-assunto.md` e use esse nome, sem `.md`, como identificador no título. Mantenha os onze campos, um por linha. Declare apenas skills existentes separadas por espaço. Cite um trecho literal de pelo menos 16 caracteres do relatório sanitizado em evals/results. O título e o trecho podem ser verificados automaticamente. O revisor independente verifica a interpretação, pertinência, privacidade e limites e registra o parecer no PR. Antes disso, a nota é uma proposta local.

Use estado `observação` ou `suspensa` e visibilidade `interna`. Em contradição, suspenda e registre o motivo na revisão. Pare se houver conteúdo privado, mesmo que marcado como interno. Remova o conteúdo antes de versionar. Não inclua respostas de reserva ou dados de clientes.

## Consulta local

Execute `npm run engineering -- lessons` para validar e gerar o índice de observações. A consulta `npm run engineering -- lessons qa-planejar plano` retorna até três sugestões por pertinência textual dentro do escopo. Termos sem correspondência podem retornar zero. Confira a evidência e cite o ID ao usar uma hipótese. Um resultado isolado não altera a skill.
