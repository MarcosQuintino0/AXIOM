# Conferência de uma leitura manual

Use este protocolo para um guia HTML emitido pelo QA Intelligence em uma
missão local autorizada, já encerrada e com dados sintéticos. O comando lê
arquivos e compara registros. **Nenhum site é aberto e nenhum HTML é
executado pelo comando.** A pessoa responsável acompanha a execução no
laboratório. O piloto de Chromium executa escolhas em um caso fixo. Aqui a
evidência consiste nos passos declarados e no TXT baixado do guia.

## Preparar o pacote

Na raiz do projeto, substitua `QA_ROOT` pela pasta privada da missão e `F2`
pelo achado desejado. Coloque os arquivos de entrada diretamente na pasta da
missão. Use arquivos UTF-8 comuns de até 16 MiB, sem links.

1. Confira o guia original em `.qa/F2.html` e registre seu SHA-256 em
   minúsculas. No PowerShell use
   `(Get-FileHash -Algorithm SHA256 -LiteralPath QA_ROOT/.qa/F2.html).Hash.ToLowerInvariant()`.
2. Antes de consultar o leitor, o responsável define as instruções literais
   do guia e a observação de referência de cada passo. A última observação
   precisa coincidir com o valor observado no relatório. Use de 1 a 100 passos.
3. Salve `referencia.json` com esta estrutura, substituindo os valores de
   exemplo. Declare a natureza sintética apenas após conferir a massa.

```json
{
  "synthetic": true,
  "author": "autor-a",
  "guideHash": "substitua-pelo-sha256",
  "steps": [
    {"action": "Consultar saldo", "observation": "4"}
  ]
}
```

```sh
npm run guide:reading -- prepare QA_ROOT F2 referencia.json
```

O comando retorna `study`, `guideHash` e `reader`. A referência privada,
vinculada ao relatório e ao guia, fica em `.qa/guide-readings/ID/`.
O ID é o hash do arquivo congelado. Use o valor de `study` no lugar de
`ID` nos próximos comandos. Entregue uma cópia isolada **somente da pasta
reader** ao participante sem contexto prévio. Preserve o original.

## Registrar a leitura e a execução

O leitor segue `instructions.md`, consulta `guide.html` e devolve uma cópia
preenchida de `form.json` antes de executar o caso. Guarde essa primeira
resposta como `resposta.json`. Use um pseudônimo diferente do autor, tipo
`human` ou `agent`, horários UTC reais com sufixo Z e listas de dúvidas,
ambiguidades e lacunas. Deixe ações desconhecidas de fora e conclusões
desconhecidas nulas. Confira a leitura isolada com o comando abaixo.

```sh
npm run guide:reading -- score QA_ROOT ID resposta.json
```

Para conferir a execução, acompanhe o mesmo participante no laboratório
permitido, na versão indicada. Registre cada ação e observação efetiva.
Ao terminar, o leitor informa o resultado, ambiente, versão e notas no
guia e baixa a validação em texto. Guarde o TXT original na pasta da missão.
Prepare `execucao.json` com os dados reais, incluindo os mesmos identificadores
de estudo, guia e leitor da resposta.

```json
{
  "study": "substitua-pelo-id",
  "guideHash": "substitua-pelo-sha256",
  "identity": "leitor-b",
  "version": "v7",
  "startedAt": "2026-12-14T12:01:00Z",
  "finishedAt": "2026-12-14T12:02:00Z",
  "steps": [
    {"action": "Consultar saldo", "observation": "4"}
  ],
  "validation": "validacao-F2.txt"
}
```

```sh
npm run guide:reading -- score QA_ROOT ID resposta.json execucao.json
```

## Interpretar o resultado

Cada apuração cria um novo `score-*.json` na pasta do estudo. O modo
`manual-record` identifica a origem. A comparação literal desconsidera
espaços nas extremidades. Uma paráfrase pode gerar divergência.

- `reading` compara a sequência e os valores esperado e observado. Inclui
  duração declarada em milissegundos e as ocorrências relatadas.
- `manual` compara ações e observações separadamente e registra o hash da
  validação do achado, sessão e execução. O tempo manual começa após a leitura.
- `firstDivergence` indica o primeiro passo diferente, ausente ou excedente.
  A completude é a fração de passos consecutivos iguais desde o início.
- Sem registro manual, `manual` e o sucesso conjunto ficam nulos. Para sucesso
  conjunto, a leitura, as ações e as observações devem coincidir com a referência
  e o TXT deve apontar “Reproduzi o bug”. Uma tentativa divergente continua
  registrada. Erros de formato e alterações nos arquivos conferidos impedem a apuração.

A ferramenta depende de declarações sobre a independência, a massa, os horários
e a execução. Os hashes detectam mudanças em relação às cópias registradas.
A autoria, a autenticidade do TXT e a execução física exigem verificação humana.
O resultado não altera a revisão oficial. Os [testes do protocolo](../../tests/contracts/guide-reading.test.ts)
usam respostas e validações simuladas, fora da amostra de leitores.
