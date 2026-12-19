# Recuperação local e controle do executor

Extensão de engenharia do [laboratório de missões](fase-3-1.md). Execute em uma cópia limpa com Node 24 e npm ci. As demonstrações são sintéticas. Nenhum modelo, servidor, banco vetorial ou credencial é necessário.

## Gerar um acervo, buscar e trocar a família

```sh
node --import tsx --input-type=module -e "import {buildStudy} from './scripts/observatory/missions/evaluation.ts';console.log(JSON.stringify(buildStudy('caixas').corpus))"
node --import tsx --input-type=module -e "import {studySearch} from './scripts/observatory/missions/evaluation.ts';for(const family of ['caixas','azulejos']) console.log(JSON.stringify(studySearch(family)))"
node --import tsx --input-type=module -e "import {buildStudy,evaluate} from './scripts/observatory/missions/evaluation.ts';import {buildIndex} from './scripts/observatory/missions/search.ts';const d=buildStudy('azulejos'),index=buildIndex(d.request,d.corpus);console.log(evaluate({...d,index,corpus:{...d.corpus,revoked:[d.request.sources[3]]}}))"
node --import tsx --test tests/unit/mission-search.test.ts tests/unit/mission-evaluation.test.ts tests/unit/mission-dispatch.test.ts tests/unit/mission-delivery.test.ts
```

Cada família produz um acerto e uma abstenção. Repita o segundo comando e compare as linhas sem relógio. Para comparação textual converta CRLF em LF, conservando o SHA-256 dos bytes originais antes da conversão. O terceiro comando reutiliza o índice anterior à revogação. Confira stale verdadeiro, zero entregas e stale-index. Refaça buildIndex com o acervo atualizado para consultar novamente.

Trocar a família muda os identificadores e termos de controle. Para um caso realmente novo, forneça a evaluate outro pedido, acervo e casos com query e target (id aceito ou null para abstenção). Acrescente o documento completo ao acervo, atualize revision e liste seu id em sources somente se autorizado. Preencha organização, produto, componente, versão, origem, vigência e texto. Use datas ISO ou instantes com fuso. Para regras estruturadas, preencha key e value. Divergências da mesma chave eliminam o grupo inteiro, inclusive no fim da lista. Sem chave não há resolução de contradições em linguagem natural. Não encaminhe as exclusões ao operador.

O adaptador padrão usa BM25 local. Um adaptador síncrono opcional recebe apenas a consulta e cópias dos itens elegíveis e devolve pares id e score positivo. Exceção provoca abstenção. Fixe limiar, adaptador e versão fora do índice. O avaliador limita a três trechos completos em 2.400 bytes UTF-8 incluindo a serialização de pares de id e texto. Conte acertos sobre todos os positivos, precisão sobre todos os trechos enviados e cobertura entre dez antes do corte. Precisão sem envio fica indisponível.

## Conferir o receptor e o custo

[Execute a sequência de geração, importação, reconciliação, relatório e painel](fase-3-1.md#reproduzir-em-checkout-limpo) uma única vez na mesma cópia, incluindo a reimportação de controle. Para cada tentativa real confira também verifyDelivery contra um registro **independente** do receptor. Use revision, index, configuration e authorization opacos, mais items com id, sha256 e bytes no emissor e id e content no receptor. O verificador soma até 2.400 bytes dos conteúdos recebidos. Inclua referências nesses bytes. O avaliador também conta a estrutura do JSON. Valores de regras diferenciam maiúsculas e minúsculas para evitar equivalências presumidas. Passe o recibo anterior na retomada. Sem comprovação no receptor, suspenda a comparação. O teste local não confirma entrega a uma IA.

O chamador serializa o acesso por tentativa e mantém o estado em armazenamento confiável. Registre pedidos e recusas externamente, persista a reserva antes do despacho e o resultado depois. Restaure pelo mesmo identificador. Autorize a confirmação apenas após divergência comprovada pelo simulador. O executor limita ações distintas e a leitura de confirmação. O cliente continua responsável por restringir o seletor de skills e outras interfaces. Nunca deduza ativação por descoberta.

Para desativar, encerre o ensaio, descarte o índice de trabalho após arquivar os recibos e use o perfil de uso sem adaptador. Nenhuma configuração é gravada no perfil. Veja a [decisão](../arquitetura/decisoes/0048-contexto.md).
