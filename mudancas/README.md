# Mudanças pendentes

Cada entrega que afeta o uso ou o processo cria aqui um arquivo próprio, `AAAA-MM-DD-assunto.md`. Outras entregas não criam nada. Não edite o `CHANGELOG.md` na entrega.

O arquivo tem um só parágrafo, sem título e sem marcador de lista, e diz `Impacto MAJOR`, `Impacto MINOR` ou `Impacto PATCH`. Escreva os links como se o texto estivesse na raiz do repositório e não aponte para outro arquivo desta pasta.

```md
A consulta passa a avisar quando a regra foi contestada. Impacto PATCH.
```

`npm run registros` confere o formato. Na preparação da publicação, `npm run registros -- --reunir` leva os textos para o `CHANGELOG.md` e apaga os arquivos. Rode antes de trocar o título da seção em desenvolvimento.
