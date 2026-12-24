# Quando for preciso usar o banco

Só em laboratório ou ambiente de teste autorizado, com usuário de permissões mínimas.

- **Ler** é o uso normal: conferir um efeito que a tela e a API não mostram. Use `ler`, que abre transação somente leitura.
- **Gravar** só para preparar um estado impossível pela API. Use `gravar`, informando quantas linhas devem mudar. Se mudar outra quantidade, tudo é desfeito.
- `UPDATE` e `DELETE` sempre pela chave primária do dado que o próprio teste criou. Nunca por nome parecido, data ou intervalo.
- Valores só como parâmetro. Nada de montar SQL com texto.
- Antes de escrever, veja no esquema os gatilhos, chaves estrangeiras e campos calculados. Gravar direto pode pular regra do sistema e criar um estado que não existe na vida real. Nesse caso o teste não vale.
- Consulta por índice, com colunas citadas e limite. Conexão única por processo e prazos curtos já vêm no modelo.
- Limpe filhos antes dos pais, na mesma transação.
