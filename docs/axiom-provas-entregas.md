# Entregar o resultado de uma investigação

Esta área transforma as provas de uma investigação do Mercado Demo em um texto e em arquivos que você pode guardar ou anexar. Tudo acontece no seu computador. A AXIOM não envia nada a ninguém.

Ela aparece quando as provas estão ligadas (`AXIOM_PROOFS=1`).

## Revisar o texto

A AXIOM prepara um texto com o resultado, os casos, a cobertura e o que não foi provado. Você pode mudar esse texto e salvar. A edição continua lá depois de reiniciar o painel. "Restaurar" volta ao texto preparado.

O texto preparado também cita a conclusão dos agentes, que é opinião e não prova. Depois que você salva uma edição, só o seu texto fala dessa opinião. O que você retirou não volta no PDF, no Word nem no pacote ZIP, inclusive no `metadados.json`. Se um agente não concordou com um resultado, o arquivo mantém esse fato, sem as palavras dele. Os casos, a evidência, a cobertura e os limites continuam nos arquivos. As respostas originais ficam na página da investigação.

Se a evidência mudar depois da sua edição, a exportação para e pede uma nova leitura.

Um endereço no texto precisa usar `https`. A AXIOM recusa endereço local, com senha ou com chave de acesso.

## Escolher os anexos

Só aparecem arquivos da investigação aberta. Você marca imagens, vídeos, passos, registros da captura e chamadas da API local. Os anexos desmarcados ficam de fora. O registro técnico exportado traz os dados da gravação, como horário e versão. Os passos detalhados e as requisições têm seleções próprias. Anotações locais não entram no ZIP. O resumo e os resultados de cada caso continuam no relatório. Confira também se alguma imagem selecionada mostra informação que você não pretende compartilhar.

Os valores, os passos e as imagens marcadas no começo são sempre da mesma execução: a primeira que sustenta o resultado. O relatório diz qual é, com o agente e a venda. As imagens das repetições começam desmarcadas. Se você marcar alguma, a legenda traz o agente, a execução e a venda dela.

Uma mídia que venceu ou foi apagada continua na lista, com o motivo, e não pode ser marcada.

## Formatos

| Formato    | O que contém                                                          |
| ---------- | --------------------------------------------------------------------- |
| Resumo     | O texto revisado, para copiar                                         |
| PDF        | Texto, cobertura, limites e cada caso com passos e imagens escolhidas |
| Word       | O mesmo conteúdo do PDF em um arquivo `.docx`                         |
| Pacote ZIP | PDF, texto, metadados em JSON, anexos escolhidos e `SHA256SUMS.txt`   |

Para conferir o pacote depois de extrair, use `sha256sum -c SHA256SUMS.txt`.

## O que cada caso comprova

O texto, o PDF, o Word e o `metadados.json` separam os casos assim:

| Situação         | O que comprova                                                                          | Pode virar proposta?             |
| ---------------- | --------------------------------------------------------------------------------------- | -------------------------------- |
| Falha confirmada | O cenário do plano deu um resultado diferente do que as regras pedem, na versão testada | Sim                              |
| Falha repetida   | O revisor repetiu um teste do plano, com dados novos, e obteve a mesma falha            | Sim                              |
| Achado adicional | Falha em outro cenário. Pode ser a mesma falha. Não responde ao sintoma do chamado      | Sim                              |
| Passou           | Só que o cenário passou na versão testada                                               | Sim, se passou em duas execuções |
| Sem conclusão    | Nada. Não é falha, achado adicional nem aprovação                                       | Não                              |

Um caso do revisor fica sem conclusão quando os valores foram diferentes, mas as regras não sustentam o que ele esperava. O relatório mostra os valores e o motivo. No pacote, cada execução traz só a comparação, "igual" ou "diferente". Quem conclui é o caso.

## O que o relatório nunca afirma

- Um teste aprovado mostra os casos executados. Ele não prova que o sintoma do chamado foi corrigido.
- Uma falha encontrada só pelo revisor aparece como achado adicional. Ela não responde ao sintoma original nem prova um defeito distinto: pode ser a mesma falha vista em outro cenário.
- Uma falha confirmada vale para o cenário testado. Sozinha, ela não comprova o sintoma relatado no chamado.
- O reteste só compara o mesmo teste, com a mesma regra, os mesmos passos e dados novos, em outra versão. Uma falha da origem que não foi repetida continua em aberto.
- Uma evidência alterada depois do registro bloqueia a exportação. A falta de uma execução também: sem a repetição, a falha deixa de ser confirmada. Isso vale para a investigação e para o reteste dela. Perder só vídeo ou imagem não muda a conclusão.
- O reteste depende da investigação original. Se uma prova dela for alterada, o reteste não mostra mais nenhuma correção, não pode ser exportado e não gera proposta, mesmo que as outras falhas estejam íntegras. Salvar o texto de novo não libera.

Um texto de reteste salvo antes dessa regra pede uma nova leitura. Confira e salve de novo para exportar.

O revisor numera os casos de novo em cada investigação, então RV-01 pode ser outro teste no reteste. Na comparação, cada linha diz qual prova abre e de qual versão. Um caso que não foi repetido abre a prova original.

## Propostas

Um teste confirmado por duas ou mais execuções iguais pode virar proposta, se as regras sustentam todas as conferências dele. Caso com fontes divergentes não pode. Uma proposta que perdeu a evidência não pode mais ser executada, aceita nem baixada.

- **Teste permanente**: guarda os passos e as conferências como dados, sem script. "Executar" cria um laboratório temporário, roda o teste nas versões indicadas e apaga o laboratório. O teste precisa falhar onde o defeito foi visto e passar em outra versão, já corrigida. Só depois disso você pode aceitar. Se o defeito ainda existe na versão mais nova, a proposta fica guardada. Quando sair a correção, execute de novo.
- **Biblioteca**: sugere um exemplo para a regra aprovada. O texto da regra não muda.

Aceitar uma proposta registra a sua decisão neste computador. A AXIOM não altera a suíte nem a Biblioteca. Para usar a proposta, exporte o JSON.

## Limites

- Os anexos de uma exportação podem somar até 200 MB. O PDF e o Word mostram até 60 imagens ou 40 MB. O restante segue no pacote.
- A proteção de dados procura credenciais, dados pessoais e pastas locais nos textos. Ela não lê o que está desenhado em uma imagem ou vídeo. Por isso a captura só abre a página do Mercado Demo, com dados sintéticos.
- O PDF e o pacote precisam do Chromium do Playwright instalado.
