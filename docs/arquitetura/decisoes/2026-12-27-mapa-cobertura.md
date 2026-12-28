# 2026-12-27-mapa-cobertura · Mapa de cobertura no painel

Estado · Aceita · 2026-12-27

## Contexto

O painel mostra se as automações passaram, mas não o que falta automatizar. Um produto sem testes não mostra nada. Uma porcentagem de cobertura engana com facilidade: um teste parecido parece vínculo, uma dúvida parece regra e o comportamento observado parece resultado esperado. Reler o produto inteiro com IA a cada visita teria custo e mudaria o mapa sem aviso.

## Decisão

O [mapa](../../axiom-mapa-cobertura.md) nasce de uma leitura calculada, sem IA, das pastas locais vinculadas ao produto, da Biblioteca e dos chamados já lidos. O painel existente ganha as páginas. O menu continua igual.

- **Caso.** Só entra na conta um caso com regra definida e origem. Casos de API saem dos limites escritos no contrato. Código, chamado e comportamento observado viram dúvida, que fica fora da conta e não pode ser automatizada antes de uma pessoa confirmar a regra.
- **Vínculo.** Um teste conta quando traz a marca do caso no título ou quando uma pessoa confirma, desde que tenha uma verificação reconhecida no próprio corpo. Semelhança é só pista. Falhar não retira a automação da conta. Sem casos, o resultado é Sem base e não 0%.
- **Mudança.** A visita compara resumos dos arquivos e avisa só quando algo mudou. Uma regra confirmada só troca por decisão de uma pessoa. Ao aceitar a troca, o teste de um caso que mudou perde o crédito até ser alterado.
- **IA.** Só roda por clique, com `AXIOM_AGENTS=1`, pelos clientes Claude ou Codex já usados no painel. Recebe documentos e código de tela que mudaram entre as fontes escolhidas, com nomes de telas, referências de testes e contexto dos casos permitidos. Precisa citar o trecho do documento para sugerir um caso. A falha preserva o mapa anterior e nunca vira uma resposta simulada.
- **Foto.** Só o endereço local cadastrado é aberto. Pedidos que alteram dados e outras origens são bloqueados, inclusive em redirecionamentos. O servidor entrega apenas imagens que constam no mapa.
- **Registro.** Cada produto e versão tem uma linha em `axiom.db`. Um registro danificado é avisado e nunca trocado por um vazio. Toda ação leva a versão exibida e é recusada quando outra está aberta.

O pedido de automação é um arquivo local. Quem escreve os testes é a sessão de automação, no repositório próprio.

Descartamos calcular a cobertura por linhas de código, porque ela não diz qual regra foi conferida. Descartamos vincular testes pelo nome, porque o erro aumentaria a porcentagem sem ninguém ver.

## Consequências

A porcentagem começa baixa em suítes que já existem, até alguém confirmar os vínculos ou marcar os testes. O número depende do que as fontes dizem e não mede qualidade. A leitura de documentos deixa lacunas em textos ambíguos. O mapa guarda trechos e fotos do produto na pasta privada da AXIOM.

Impacto MINOR compatível. Para reverter, retire as páginas e o motor do mapa. As tabelas `coverage_maps` e `coverage_choices` e a pasta `coverage` podem ficar, porque nenhuma outra parte as lê.
