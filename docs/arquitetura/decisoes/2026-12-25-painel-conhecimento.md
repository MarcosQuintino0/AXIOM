# 2026-12-25-painel-conhecimento · O painel lê o Knowledge Core por vínculo explícito e separa regra de trava

Estado · Aceita · 2026-12-25

## Contexto

O proprietário aprovou o novo desenho de Repositórios e a entrada do Knowledge Core no painel. Duas questões precisavam de limite claro.

A primeira é de onde o painel lê as regras de um produto. As bases ficam em pastas privadas, com escopo e fontes próprios ([0004](0004-conhecimento.md), [0025](0025-perfil-produto.md)). Procurar bases pelo nome do produto, ou receber a pasta pela tela, poderia mostrar o conhecimento de um produto em outro.

A segunda é o significado de “bloqueado”. O desenho mostra os limites dos agentes ao lado do estado do Git. A regra dos agentes não é uma trava técnica, e o painel não tem como comprovar o isolamento de um laboratório.

## Decisão

- **Vínculo escrito pelo operador.** O arquivo `knowledge.json`, na pasta da AXIOM, liga o produto cadastrado a uma pasta privada, uma organização e um produto. A identidade precisa ser igual à do `scope.json`. Pasta relativa, atalho, base repetida ou pasta dentro de um repositório cadastrado são recusados.
- **Somente leitura e sem caminho por HTTP.** A tela usa as funções existentes do conhecimento, com a versão, a data e as fontes do escopo. Os parâmetros do endereço só filtram itens já autorizados. Uma falha não mostra caminho nem detalhe técnico.
- **A autoridade continua na base.** Aprovada, contestada ou hipótese vêm das regras de revisão existentes. O painel não aprova regra e não transforma um comportamento observado em resultado esperado.
- **Exemplos só na demonstração.** Um produto sem vínculo mostra que não está ligado.
- **Proibido e Bloqueado são palavras distintas.** Proibido é a regra para os agentes. Bloqueado é a trava do [0071](0071-axiom-produtos.md), lida no clone.
- **Isolamento negado por padrão.** A cópia temporária do [0067](0067-copia-descartavel.md) aparece com quatro condições não comprovadas. O painel não verifica, não executa e não oferece um botão para liberar.

Foram descartados reaproveitar o `QA_PRODUCT_REGISTRY`, porque ele exige uma missão ativa e serve à entrada dos agentes, e criar um formulário para o vínculo, porque um caminho recebido pela tela ampliaria o que o painel pode ler.

## Consequências

Impacto MINOR compatível. Os endereços, o cadastro, a trava e o histórico continuam válidos. Quem não criar `knowledge.json` vê apenas a orientação para ligar a base.

O operador edita um arquivo à mão, e um erro nele deixa a tela sem regras até ser corrigido. O painel não comprova que um agente externo respeitou a regra. Rever quando houver um verificador de isolamento com prova própria ou quando mais de uma pessoa usar a mesma instalação.
