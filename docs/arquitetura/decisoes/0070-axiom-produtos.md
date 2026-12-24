# 0070 · Produtos, permissões e chamados simulados na AXIOM

Estado · Aceita · 2026-12-23

## Contexto

A AXIOM atendia um produto por processo, configurado em um arquivo. O operador precisa cadastrar mais de um produto pela tela, entrar no teste que falhou e ensaiar a chegada de um chamado. Também quer impedir que uma IA faça commit ou push em um repositório sem permissão. O uso é pessoal, em um computador, com o próprio acesso ao GitHub. Conta de serviço, contêiner e intermediário de envio foram descartados pelo proprietário por não caberem nesse uso.

## Decisão

- **Produtos separados.** Cada produto tem endereço, histórico, chamados e repositórios próprios. O endereço da página define o produto, por isso duas abas não se misturam. Um repositório pertence a um só produto. O cadastro fica em `products.json`, na pasta da AXIOM.
- **GitHub Actions pelo GitHub CLI.** A AXIOM chama `gh api` só com GET e caminhos montados a partir de nomes validados. Ela não recebe nem guarda o token. Um relatório JUnit publicado como artefato mostra os testes. Sem relatório, a tela diz que não há leitura.
- **Trava local de Git.** Com um clique do operador, a AXIOM grava configurações em `.git/config` da pasta escolhida. Um gancho `reference-transaction` recusa commits que ainda não existem no remoto. Uma regra `pushInsteadOf` recusa envios. O estado é lido de novo a cada abertura da tela. Nenhum arquivo do produto muda, e a trava pode ser retirada na mesma tela. É a única escrita da AXIOM em um clone e exige ação do operador. Agentes não a acionam durante uma investigação.
- **Chamado simulado.** Ele entra na mesma fila que o Zoho usará, sempre marcado como simulado. O plano espera a aprovação do operador. Depois, os testes escolhidos do repositório de automação rodam duas vezes na cópia local, contra um endereço de loopback. Antes, o Playwright lista os testes sem executá-los. Um teste fora do plano ou um `baseURL` diferente impede a rodada. Uma falha sem valor comparado fica inconclusiva.

## Consequências

Impacto MINOR compatível. O perfil por `AXIOM_PROFILE`, a demonstração e o histórico existente continuam válidos. Rodar testes locais executa o código do repositório que o operador cadastrou, sem repassar tokens de integração.

A trava vale para pessoas e para IA, porque o Git não distingue quem digitou. Ela resiste a `--no-verify`, mas não a quem altera a configuração de propósito, usa outro clone ou a API do GitHub. Por isso é uma barreira contra envio sem permissão, não um limite de segurança. Os ganchos que a pasta já tinha continuam rodando. A edição de arquivos por ferramentas de fora da AXIOM não é controlada.

Jobs, log e testes detalhados existem só para o GitHub. O GitLab mantém a lista de pipelines. Rever quando o Zoho for ligado a produtos cadastrados ou quando houver mais de uma pessoa usando a mesma instalação.
