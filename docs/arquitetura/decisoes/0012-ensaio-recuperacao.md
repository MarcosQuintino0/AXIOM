# 0012 · Ensaio de recuperação do conhecimento

Estado · Proposta · 2026-12-17

## Contexto

O [ADR 0004](0004-conhecimento.md) guarda o conhecimento de cada produto em um banco SQLite privado. Um operador pode manter uma cópia desse banco fora da pasta de QA. Antes de confiar nela, ele precisa saber se a cópia corresponde ao estado atual sem restaurá-la. Abrir a cópia com outra ferramenta ignoraria as revogações posteriores e poderia gravar no diário. Substituir o banco atual pela cópia reintroduziria fontes revogadas. Consultar índices ou planos daria crédito a derivados que a cópia não comprova.

## Decisão

Oferecer o comando opcional `knowledge rehearse`, somente leitura, fora de avaliações cegas. O pedido fica na pasta de QA atual e contém apenas `authorized`, `blind`, `copyRoot` e `sha256`. O escopo e a concessão vêm sempre da pasta atual, nunca da cópia. O resumo SHA-256 vem de um manifesto confiável registrado quando a cópia foi feita.

Recusar o mesmo banco ou arquivos com outro nome para ele, banco ausente em qualquer lado, diário ou WAL pendente, identidade ou versão de esquema divergente, banco corrompido ou incompleto, resumo divergente e parâmetros inválidos ou extras. Abrir os dois bancos em transações de leitura aninhadas, adquirindo primeiro a política do banco atual. Unir as revogações dos dois lados. Reaplicar a concessão, a vigência e as dependências de origem de hoje por `authorizedView`. Comparar a última revisão efetiva de cada lado em `scope.asOf` e exigir as duas.

Devolver somente as revisões, os itens autorizados e atuais com mesmo ID e mesmo resumo, em ordem determinística, e a contagem dos demais itens autorizados e atuais de cada lado. Um item alterado conta nos dois lados. Nunca devolver textos, caminhos, detalhes de política nem identidades de itens revogados ou fora da concessão. Não ler índices nem planos. Não conceder aprovação nem cobertura. Qualquer falha encerra o ensaio com uma mensagem genérica.

## Consequências

O operador verifica uma cópia sem gravar em nenhum dos bancos e sem tratá-la como restauração ou autoridade. A recuperação recomendada continua sendo reconstruir o estado a partir de fontes autorizadas. A obrigação de descartar cópias anteriores a uma revogação permanece, mesmo quando o ensaio oculta as referências afetadas. O comando não recupera diários. Uma cópia com diário pendente pode estar incompleta e deve ser substituída. Os dois bancos precisam usar o modo de diário de reversão. O banco atual nessa condição segue a recuperação com concessão própria do [ADR 0010](0010-indice-criterios.md).

O resumo detecta divergência em relação ao manifesto e não protege contra quem controla os dois. Uma transação SQLite não congela arquivos externos, por isso a cópia precisa estar parada. O ensaio compara uma versão e uma data por execução e não reconstrói o histórico. Versões anteriores da ferramenta não conhecem o comando. Para reverter, remover o comando. Nenhum banco do usuário é alterado. Rever a decisão se o ensaio passar a exigir comparação histórica ou restauração assistida.
