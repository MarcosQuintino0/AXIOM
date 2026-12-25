# Missão e roteiro da tela

Leia ao montar os arquivos. Guarde-os na pasta de trabalho do QA, fora das fontes. Caminhos relativos partem da pasta em que o `qa` roda, exceto os de `comando`, que partem da `pasta` da versão. Campos desconhecidos são recusados.

## Missão só de tela

```json
{
  "produto": "loja-tela",
  "autorizacao": {
    "responsavel": "Responsável pelo sistema",
    "inicio": "2026-01-01T00:00:00Z",
    "fim": "2026-01-31T00:00:00Z"
  },
  "fontes": ["../loja-web"],
  "telas": {
    "local": { "endereco": "http://127.0.0.1:5173", "permitir": ["POST /api/auth/login"] }
  },
  "frontend": {
    "ambiente": "local",
    "versoes": {
      "original": {
        "descricao": "Código atual",
        "pasta": "../copias/web-original",
        "comando": ["node", "servidor.mjs"],
        "ambiente": {}
      }
    }
  }
}
```

- `ambiente` de `frontend` é o nome de uma entrada **local** de `telas`. `permitir` lista só o necessário para entrar. Toda outra escrita é bloqueada.
- A CLI liga e desliga o frontend. Deixe a porta livre. `comando` é uma lista, sem shell: chame o programa direto (`node`, `java -jar`), não `npm` ou `mvn`. A CLI **não compila**: compile cada cópia antes.
- Declare cada cópia alterada como nova versão, quando ela existir. Ela não pode ficar nas fontes nem ter remoto Git.
- Sirva a cópia como o produto é servido (compressão, prazo de guarda, endereço de entrada). Se precisar criar um servidor de arquivos, crie só na cópia, igual em todas as versões, e não tire conclusões sobre compressão ou guarda.

### Com backend

Se o backend já está no ar e não muda, basta o frontend apontar para ele. Para a CLI ligá-lo, acrescente à missão `api` (`endereco`, `saude`) e `versoes.original` (`descricao`, `pasta`, `comando`, `ambiente` com o banco local) e, se houver, `restaurar`. A porta precisa estar livre. Os campos estão no [modelo da API](../../qa-performance-api/references/missao.md).

### HTML montado no servidor

Quando o próprio sistema entrega as páginas, a versão do frontend é ele: `comando` e `ambiente` (banco local) vão em `frontend.versoes`, sem `api`. A mudança pode ser no servidor e na página, na mesma cópia. Mantenha os dados iguais entre as versões.

## Roteiro

Um por tela, sem dado pessoal. `${NOME}` vem de variável de ambiente e não é gravado.

```json
{
  "nome": "Pedidos > Lista",
  "caminho": "/pedidos",
  "pronto": "table[data-estado=\"pronto\"] tbody tr",
  "perfil": "computador",
  "entrar": [
    { "abrir": "/entrar" },
    { "preencher": "#usuario", "valor": "consulta.teste" },
    { "preencher": "#senha", "valor": "${SENHA_QA}" },
    { "clicar": "button[type=submit]" },
    { "esperar": "nav" }
  ],
  "esconder": [".email"],
  "conferir": [
    {
      "nome": "próxima página",
      "passos": [{ "clicar": ".proxima" }, { "esperar": ".pagina:has-text(\"Página 2\")" }]
    }
  ],
  "estados": [
    { "nome": "API com erro", "api": "GET /api/orders", "status": 500, "esperar": "[role=alert]" },
    {
      "nome": "lista vazia",
      "api": "GET /api/orders",
      "corpo": { "content": [] },
      "esperar": ".vazio"
    },
    { "nome": "API lenta", "api": "GET /api/orders", "atraso_ms": 3000, "esperar": ".carregando" }
  ]
}
```

| Campo                | Regra                                                                                                                                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pronto`             | Seletor **CSS puro** (sem `:has-text`) que só existe quando os dados chegaram. Título, esqueleto ou tabela vazia medem errado.                                                                                  |
| `caminho`            | Abra um caso pesado e real: o registro com mais itens, o filtro mais usado.                                                                                                                                     |
| `perfil`             | `computador` (padrão) ou `celular`, conforme quem usa.                                                                                                                                                          |
| `esconder`           | Áreas que mudam sozinhas: relógio, contador ao vivo, lista sem ordem fixa. Números que já variam na original não são comparados entre versões.                                                                  |
| `conferir`           | Visite **tudo o que a mudança pode tocar**: ordenar, filtrar, paginar, abrir detalhe, abas, gráfico, imagem, voltar.                                                                                            |
| `esperar`            | Algo que só aparece **depois** da ação. Se já estava na tela, a conferência não prova nada.                                                                                                                     |
| `clicar`             | Um elemento só. Em lista, aponte a linha: `tr.item >> nth=0`. Se um passo falha na original, a comparação para antes de medir.                                                                                  |
| `estados`            | Ao menos erro e lista vazia; lentidão se a mudança mexe no carregamento. Só leitura (`GET`), respondida pelo navegador.                                                                                         |
| `chamadas_esperadas` | Só para mudança proposital: `[{ "chamada": "GET /api/orders", "de": 2, "para": 1 }]`. `{id}` vale por qualquer parte do caminho e, sem `?`, a consulta é ignorada. A mensagem da diferença traz a linha pronta. |

A comparação roda cada situação em janela larga e estreita, e confere textos, controles, erros, chamadas e prints. Gravações são bloqueadas: o que salva dados fica sem conferência na tela, então responda pelo código e pelos testes do projeto.

### Tela sem chamada de dados

Se a página chega pronta do servidor, declare só `conferir` e omita `estados`. Quem decide é a ferramenta: se nenhuma leitura das duas versões, em nenhuma situação, fizer pedido de dados (`fetch`, `XHR`, eventos do servidor ou conexão aberta) depois do login, ela dispensa `estados` e registra isso. Um único pedido desses, mesmo de terceiro, mantém a exigência.

## O que a medição grava

Em `.qa/performance/<produto>/medidas-de-tela/<id>/`, leia só o `causas.md`. A saída do terminal já traz os tempos, a divisão do tempo até os dados e as primeiras pistas. O `--id` não se repete.
