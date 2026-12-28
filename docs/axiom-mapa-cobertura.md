# Mapa de cobertura

O mapa mostra o que o produto tem, o que já tem teste automatizado e o que falta. Ele funciona no [painel AXIOM](axiom.md) em produtos cadastrados e pode começar sem nenhum teste. O motivo do desenho está na [decisão](arquitetura/decisoes/2026-12-27-mapa-cobertura.md).

## Criar o primeiro mapa

1. Em **Repositórios**, vincule o código do produto com a pasta local. Se já existirem testes, vincule também o repositório deles.
2. No Painel, na seção Mapa de cobertura, clique em **Mapear produto**.
3. Confira a versão. Quando o `package.json` informa uma, ela já vem preenchida. Cada versão tem o seu mapa. Uma aba aberta em outra versão não altera o mapa atual. O painel recusa a ação e explica o motivo.
4. Escolha as fontes e clique em **Mapear fontes selecionadas**.

| Fonte | O que traz |
| --- | --- |
| Código do frontend | As telas |
| Documentos e Biblioteca | As regras, com o arquivo e a linha |
| Contrato da API, em OpenAPI JSON | As operações e os casos de limite, obrigatório, nulo e tipo |
| Chamados já lidos | Dúvidas para confirmar, nunca o resultado esperado |

A leitura não usa IA e não altera o produto. O que não pôde ser lido aparece como aviso no mapa.

O mapa também abre pelo nome de uma automação de API ou de Front-end no Painel, e pelo botão **Mapa de cobertura** na página da automação. Os dias, a última execução e a seta continuam levando às execuções.

## Entender as porcentagens

A porcentagem é a quantidade de casos com automação dividida pela quantidade de casos com regra definida. **Como calculamos?** mostra a conta por camada e por módulo.

| Situação | Entra no total | Conta como automatizado |
| --- | --- | --- |
| Teste vinculado que passou | Sim | Sim |
| Teste vinculado que falhou | Sim | Sim, porque a automação existe |
| Teste vinculado sem execução conhecida | Sim | Sim |
| Sugestão, selecionado ou pedido de automação | Sim | Não |
| Teste escrito para uma regra que mudou | Sim | Não, até o teste ser revisto |
| Dúvida | Não | Não |

Sem nenhum caso com regra, a tela mostra Sem base. Isso é diferente de 0%. A porcentagem fala dos casos que o mapa conhece. Ela não prova que o produto está todo coberto nem que ele funciona.

## Vincular um teste a um caso

- **Pela marca:** escreva a marca do caso no título do teste, como `[AX-1e0d2f5c2c]`. O pedido de automação traz a marca de cada caso.
- **Pela pessoa:** abra o caso, confirme uma sugestão ou busque o teste em **Vincular outro teste**. **Desfazer vínculo** retira um engano.

Um nome parecido é só uma pista. O teste só conta se estiver ativo e tiver uma verificação reconhecida no próprio corpo. Uma verificação escondida numa função auxiliar pode passar despercebida. Se o relatório não distinguir entre dois testes com o mesmo nome, o resultado fica desconhecido. O resultado vem da última execução lida no GitHub Actions ou de um relatório JUnit na pasta dos testes. A versão do produto usada nessa execução não é conhecida.

## Escolher casos e pedir automação

1. Marque os casos na tela ou na operação. A seleção continua guardada ao fechar o painel.
2. Em **Automatizar**, confira a lista e clique em **Criar pedido de automação**.
3. Baixe o pedido e leve ao repositório de testes. Ele traz regra, passos, entrada, resultado esperado e marca.

O pedido fica neste computador. Em **Ver pedidos de automação**, o texto original continua disponível mesmo depois que a regra muda ou sai do mapa. A lista de casos ao lado mostra a situação atual. Ele não escreve testes, não altera o produto e não muda a porcentagem. **Revisar depois** guarda o caso para outra hora. Uma dúvida não pode ser selecionada. Para usá-la, confirme a regra e informe de onde ela veio.

## Fotos das telas

A foto é tirada do endereço local cadastrado no produto. O navegador só lê: outra origem e qualquer pedido que possa alterar dados são bloqueados. A legenda mostra a versão, o endereço e a data. Clique para ampliar. Quando a regra cita um campo encontrado na tela, a foto o destaca.

Sem foto, a tela explica o motivo. Os casos comuns são produto parado, tela que pede login e endereço com código, como `/pedidos/{id}`. Nesse último, informe um endereço real da tela. Uma foto antiga avisa quando o código mudou.

## Quando o produto muda

Ao abrir o Painel ou o mapa, o AXIOM compara os arquivos com a última leitura. Essa conferência não usa IA. Sem mudança, nada aparece. Em **Configurar avisos**, escolha quais mudanças avisam no Painel. O mapa sempre mostra todas.

| Ação | O que faz |
| --- | --- |
| **Atualizar sem IA** | Lê tudo de novo e recalcula |
| **Atualizar mapa com IA** | Faz o mesmo e pede a um agente a leitura do que mudou |

Uma regra confirmada não muda sozinha. Se a fonte disser outra coisa, a tela mostra a regra vigente ao lado da proposta e espera a sua decisão. Ao aceitar a nova regra, os testes dos casos que mudaram deixam de contar até o arquivo deles mudar. Em um contrato da API, um caso com a mesma entrada e o mesmo resultado mantém o seu teste. A alteração do arquivo permite reconhecer novamente o vínculo. Confira se a verificação acompanha a regra, pois o AXIOM não consegue provar isso só pela edição. O histórico guarda o que foi lido, o efeito e a decisão.

## Usar a IA

O botão só aparece com `AXIOM_AGENTS=1` e com o Claude Code ou o Codex instalado e conectado. A IA só trabalha depois do clique, consome cota ou gera custo e envia dados ao fornecedor. Confirme que esse uso é permitido para o produto. A seleção limita quais documentos e telas podem ser enviados. Sem o frontend, o agente não recebe as telas para relacionar às regras.

- O agente recebe documentos e código de tela alterados das fontes selecionadas, nomes das telas, caminhos e títulos dos testes e contexto dos casos permitidos. O painel oculta segredos que reconhece.
- Ficam de fora o contrato da API e seus casos calculados, rotas de servidor reconhecidas, Biblioteca, chamados, respostas de uma pessoa e fotos. Um documento selecionado pode conter texto sobre a API ou outros dados internos. Confira o conteúdo antes de autorizar o envio.

Uma sugestão só vira caso quando cita uma frase que existe no documento. As outras viram dúvida ou são descartadas. O agente não executa testes nem decide uma regra. Se ele falhar, for cancelado ou responder fora do formato, o mapa anterior continua valendo. A tela e o histórico mostram a falha.

## Limites

- Contratos em YAML não são lidos. O mapa avisa.
- A leitura considera até 2.000 arquivos por repositório e até 32 MiB no conjunto. O que ficou de fora é avisado, e os casos já conhecidos continuam no mapa.
- Telas criadas só pela organização de pastas, sem uma rota escrita no código, não são encontradas.
- A leitura de documentos reconhece frases que afirmam uma regra. Texto ambíguo vira dúvida ou fica de fora. Confira as fontes na Biblioteca do mapa.
- O catálogo revisado do `product-map` não é importado. O mapa usa o mesmo leitor de testes.
- Um arquivo com mais de 1 MiB fica fora da leitura. Um arquivo com mais de 40 mil bytes não é enviado à IA. Os dois casos são avisados.
- Mapas, seleção e pedidos ficam em `axiom.db`, e as fotos em `coverage`, na pasta da AXIOM. Eles podem conter dados do produto.
