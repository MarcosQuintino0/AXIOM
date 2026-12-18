# Encontrar um critério entre vários catálogos

Este fluxo experimental exige adesão explícita. A avaliação de eficácia está pendente. Use o piloto quando souber o identificador e a revisão do critério, mas precisar localizar seu catálogo. Se já tiver o catálogo e a revisão conferidos, use a [consulta direta](mapa-cobertura.md#consultar-um-critério). As duas formas verificam a regra na base e as provas nas origens. Nenhuma delas executa o teste.

## Preparar na área privada

Confirme a organização da entrega antes de consultar ou reconstruir o índice. Se o campo `organization` estiver ausente ou em branco, peça o identificador ao responsável pela missão. Não deduza a organização pelo nome do produto. O comando informa o campo necessário antes de abrir os catálogos e as concessões de leitura.

O operador deve conceder acesso ao produto, à versão, à entrega e a todos os catálogos e fontes envolvidos. Separe fisicamente a área por autorização. A declaração do operador em arquivo não autentica o solicitante. Desative o acesso ao acervo em missões cegas. Mantenha materiais restritos, gabaritos e registros de engenharia fora dos catálogos funcionais.

Declare de 1 a 64 catálogos, no máximo 50 mil critérios em cada um e 200 mil referências no conjunto. Um vínculo declarado sem regra disponível impede a reconstrução inteira. Se um catálogo falhar, confira os demais individualmente pelo caminho direto, desde que autorizados. Resumos permitem reconhecer identificadores previsíveis e não protegem contra substituição intencional por quem controla o banco. Se houver dúvida sobre a integridade da área, suspenda o uso e confira as origens com o operador.

Use mapas revisados, com a mesma entrega completa e a mesma referência para o arquivo de escopo. Um catálogo local aponta para suas sessões e seus vínculos. A origem permanece responsável pelo dado. Não copie relatórios nem transcrições de sessões para dentro do índice.

Exemplo ilustrativo de `consulta.json` na pasta de QA. Troque os identificadores, revisões, ambiente e arquivos pelos valores concedidos pelo operador.

```json
{
  "schema": 1,
  "blind": false,
  "access": "read",
  "scopeFile": "escopo.json",
  "delivery": {
    "organization": "org1",
    "product": "produto1",
    "version": "2.0",
    "environment": "lab",
    "profile": "padrao",
    "components": { "web": "abc", "api": "def" }
  },
  "catalogs": [
    { "id": "cadastro", "path": "cadastro.json" },
    { "id": "consulta", "path": "pesquisa.json" }
  ]
}
```

## Construir e conferir

Somente com autorização de escrita, o operador prepara `construcao.json` com os mesmos campos e `access` igual a `rebuild`. A reconstrução substitui o índice da entrega. Coordene com os outros operadores que utilizam a mesma área privada. Compare a quantidade de catálogos, as referências e o resumo devolvido com a preparação anterior. Uma referência indica uma ligação de catálogo, critério e revisão. Não conte referências como testes nem como critérios distintos.

```sh
node src/cli.mjs --root PASTA product-map index-rebuild construcao.json
node src/cli.mjs --root PASTA product-map lookup consulta.json pedido.json
```

Use em `pedido.json` o mesmo [pedido da consulta direta](mapa-cobertura.md#consultar-um-critério), com a entrega do manifesto. Se houver raízes externas autorizadas, passe as concessões `apelido=pasta-absoluta` somente ao final da consulta. O pedido aceita ainda `catalog` para selecionar um identificador concedido e `limit` de 1 a 100 para limitar provas exibidas. O padrão é 10.

| Resultado | Como prosseguir |
| --- | --- |
| `resolved` | Confira a autoridade de `answer`, o efeito comparado e a origem de cada prova. `omitted` conta as provas que ficaram fora da resposta. Use a consulta direta antes de relatar todas as tentativas. |
| `ambiguous` | Peça ao responsável que distinga os catálogos. Informe `catalog` no pedido somente depois de identificar a origem. |
| `unavailable` | Registre que falta uma referência elegível. Verifique identidade e permissão. |
| `not-indexed` ou `refresh-required` | Registre a pendência. Se tiver o catálogo exato, consulte diretamente. A leitura não reconstrói nada. |
| Erro de arquivo, vínculo ou sessão | Preserve o diagnóstico na área privada e peça a origem correta. Não interprete erro como ausência de defeito. |

### Consultar diretamente quando faltar o índice

Se o operador já confirmou qual catálogo usar, é possível incluir no pedido `catalog` com o identificador concedido e `directIfMissing` com o valor booleano `true`. Os outros campos do pedido continuam obrigatórios. Sem essa opção, a consulta preserva a resposta habitual.

Quando faltar o índice e existir uma visão atual da entrega, a ferramenta consulta somente o catálogo indicado. Os campos `index` com valor `missing` e `read` com valor `direct` identificam essa leitura. Registre a ausência do índice mesmo se a referência for encontrada. O limite de provas exibidas e a contagem de omissões continuam valendo.

Uma revogação pode ter provocado a ausência do índice. A consulta confere de novo a autoridade das fontes. Ela pode devolver `unavailable` mesmo que já tenha mostrado uma resposta antes. Se não houver uma visão de conhecimento inicial, o resultado continua `not-indexed`. Uma revisão divergente continua exigindo atualização.

Quando um catálogo ou a permissão mudar, confira as fontes e solicite uma nova construção autorizada. Se um artefato tiver sido salvo antes de uma interrupção, mantenha o original e registre o trabalho pendente. Repita a construção a partir das fontes atuais, compare totais e confira uma consulta conhecida. A reconstrução não republica o artefato nem cria uma tentativa.

Ao restaurar uma cópia, confirme com o responsável quais fontes foram revogadas desde sua criação. Reaplique essas restrições antes de permitir acesso, inclusive em outra pasta. Não use uma cópia desatualizada como prova da permissão vigente. Para desligar a integração, deixe de fornecer o manifesto e use os comandos diretos já autorizados.

## Recuperar depois de uma interrupção

Se o processo parar durante a troca, uma consulta somente leitura pode não conseguir abrir a base. O SQLite precisa concluir a recuperação do diário com permissão de escrita. Não apague o diário nem substitua o banco por uma cópia antiga. Interrompa gravações concorrentes e confirme com o operador a identidade da área privada, a versão e o escopo atual.

Com autorização específica para recuperar o banco do produto, prepare `recuperacao.json` com os campos do manifesto, sem `catalogs` e com `access` igual a `recover`. A recuperação vale para o arquivo do produto inteiro, inclusive suas demais entregas. Use o comando abaixo.

```sh
node src/cli.mjs --root PASTA product-map index-recover recuperacao.json
```

O resultado `verified` informa que o SQLite conseguiu abrir o banco e que a verificação rápida de consistência passou. Confira a geração ativa com o manifesto de leitura e os arquivos originais autorizados. Uma operação que parou antes da confirmação deve preservar a geração anterior. Se a confirmação ocorreu antes da perda da resposta, a geração nova já pode estar ativa. Se a origem mudou, faça uma nova construção autorizada. Sem autorização para recuperar, mantenha a pendência com o operador.
