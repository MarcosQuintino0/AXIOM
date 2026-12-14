# Regressão visual no Chromium

O [teste visual](../../tests/browser/visual-regression.test.ts) gera o guia de
reprodução manual, o painel de skills e o painel de sessão com dados sintéticos.
Ele abre os três arquivos locais em Chromium offline, com preferência pelo tema
claro, para conferir a apresentação escura das páginas. Usa duas dimensões de
tela em pixels CSS, 1280 × 900 e 390 × 844. A segunda também emula toque.

Os testes existentes de [guia](../../tests/browser/guide.test.ts) e
[observatório](../../tests/browser/observatory.test.ts) cobrem navegação,
interações e rolagem. A nova verificação compara medidas do layout e pixels
de uma captura real por tela.

## Referências visuais

| Região | Largura e colunas no computador | Largura e colunas no celular | Controle visível | Fundo amostrado |
| --- | --- | --- | --- | --- |
| Passos do guia | 1160 px, 2 | 363 px, 1 | Alvo ilustrado | Esperado e observado, `#151e32` |
| Indicadores das skills | 1190 px, 4 | 367 px, 2 | Primeira skill | Primeiro indicador, `#111720` |
| Resumo da sessão | 1040 px, 4 | 359 px, 1 | Progresso da missão | Primeiro contador, `#131e2f` |

O teste espera as fontes e mede os elementos renderizados. Aceita cinco pixels
de diferença na largura e um de rolagem horizontal. Uma célula precisa medir
pelo menos 100 × 50 pixels. O navegador decodifica a captura PNG em memória e
compara a cor de cada pixel com a referência. Pelo menos 60% da área amostrada
deve apresentar o fundo esperado, com até quatro níveis de diferença em cada
canal RGB. Essa margem acomoda texto, ícones e diferenças de renderização entre
sistemas operacionais. Alterações pequenas na tipografia ou em regiões fora
das amostras podem passar despercebidas.

## Como validar uma mudança

Com as dependências e o Chromium do projeto preparados, execute na raiz do
QA Intelligence.

```sh
npm run build
node --import tsx --test --test-concurrency=1 tests/browser/visual-regression.test.ts
```

Em cada uma das seis combinações, o teste primeiro exige que a página original
passe. Depois aplica três alterações isoladas na página aberta e exige uma falha
específica para cada uma. Escurece a região capturada até preto, oculta o
controle e reduz a largura da grade. O primeiro caso altera os pixels mesmo
preservando o valor da cor de fundo no CSS. Os estilos injetados existem apenas
no navegador de teste. Os arquivos temporários são removidos ao final.

Se uma mudança visual for intencional, confira os dois tamanhos de tela e
registre no PR a justificativa antes de atualizar a referência correspondente
em `baselines`. Preserve os controles negativos. As capturas ficam em memória,
sem arquivos de imagem versionados.
