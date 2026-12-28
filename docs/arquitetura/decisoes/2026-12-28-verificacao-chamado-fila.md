# 2026-12-28-verificacao-chamado-fila · Verificação local de um chamado real da fila

Estado · Proposta · 2026-12-28

## Contexto

A [fila do Zoho](2026-12-27-fila-zoho.md) mostra o chamado real, mas a leitura não concede autorização para testar. O painel já tinha leituras repetidas do laboratório, histórico e parecer, usados só pelo perfil por arquivo e pelos chamados simulados. Faltava ligar as duas partes sem deixar um texto externo escolher o que roda.

Foram descartadas três alternativas. Um formulário para escrever a verificação faria o alvo e o valor esperado chegarem pelo navegador. Derivar verificações da descrição trataria conteúdo externo como instrução. Copiar o chamado para a lista do perfil antigo ou para os simulados misturaria origens e perderia a conferência do quadro.

## Decisão

- **Autorização escrita pelo operador.** O arquivo `verifications.json`, na pasta da AXIOM, liga produto, projeto, laboratório, item e número do chamado às leituras permitidas. Segue o modelo do [vínculo do conhecimento](2026-12-25-painel-conhecimento.md). Campo desconhecido ou inválido recusa o arquivo inteiro.
- **Confirmação ligada ao plano.** O formulário envia o chamado, a marca de confirmação e o resumo SHA-256 do plano. O servidor relê o Zoho, refaz o plano e compara. Outros campos são ignorados. A autorização é refeita antes da primeira leitura do laboratório.
- **Versão comprovada pelo laboratório.** Um campo autorizado informa a versão antes e depois. Outra versão é um problema do ambiente e deixa o resultado inconclusivo.
- **Sem aprovação do chamado.** Quando tudo passa, o estado gravado é próprio e aparece como Sem divergência. As lacunas entram no registro e no rascunho.
- **Mesmo motor.** O `Workspace` executa um trabalho por vez, com pausa e cancelamento. As leituras continuam em `probes`, e o histórico em `Journal`. Não há opção de IA nesse caminho.
- **Registro mínimo.** O histórico guarda código, título e identificadores. A descrição e os comentários do Zoho não são copiados.

## Consequências

Impacto MINOR compatível. Sem o arquivo, a tela explica o que falta e nada roda. Perfis, simulações e registros anteriores mantêm o comportamento.

O operador edita um arquivo à mão e responde pela qualidade dos critérios. Um laboratório que não informa a versão em um campo de primeiro nível ainda não pode usar esse caminho. As leituras não cobrem tela, gravação, autenticação nem parâmetros de consulta. A versão conferida antes e depois não prova que ela ficou igual durante todo o intervalo. O título do chamado permanece no histórico local depois da desconexão.

Os testes usam Zoho e laboratório sintéticos e não comprovam o uso em um produto real. Rever quando for necessário rodar a suíte local do produto a partir do chamado, ou quando mais de uma pessoa usar a mesma instalação. Para reverter, apague `verifications.json`. Uma versão anterior do painel mostra o estado novo como texto não reconhecido.
