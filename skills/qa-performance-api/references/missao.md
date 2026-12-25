# Modelo de missão

Guarde o arquivo fora das fontes. Caminhos relativos partem da pasta em que o comando `qa` roda, exceto os de `comando`, que partem da `pasta` da versão. Campos desconhecidos são recusados.

Comece só com `original`. Declare cada cópia alterada quando ela existir.

```json
{
  "produto": "loja-teste",
  "autorizacao": {
    "responsavel": "Responsável pelo sistema",
    "inicio": "2026-01-01T00:00:00Z",
    "fim": "2026-01-31T00:00:00Z"
  },
  "pasta_k6": "../qa-loja/k6",
  "fontes": ["../loja-backend"],
  "openapi": "../loja-backend/openapi.json",
  "automacao": "../loja-testes-api",
  "api": { "endereco": "http://127.0.0.1:8080", "saude": "/actuator/health" },
  "ambiente_k6": { "USUARIO_CONSULTA": "consulta@loja.test", "REQUISICOES_POR_SEGUNDO": "20", "SEGUNDOS_DE_MEDICAO": "60" },
  "segredos_k6": ["SENHA_API"],
  "banco": { "tipo": "postgresql", "conteiner": "loja-db", "base": "loja", "usuario": "loja" },
  "versoes": {
    "original": {
      "descricao": "Código atual",
      "pasta": "../copias/loja-original",
      "comando": ["java", "-Xmx512m", "-jar", "target/loja.jar"],
      "ambiente": { "SPRING_DATASOURCE_URL": "jdbc:postgresql://127.0.0.1:5433/loja" }
    },
    "lote": {
      "descricao": "Itens carregados em lote",
      "pasta": "../copias/loja-lote",
      "comando": ["java", "-Xmx512m", "-jar", "target/loja.jar"],
      "ambiente": { "SPRING_DATASOURCE_URL": "jdbc:postgresql://127.0.0.1:5433/loja" }
    }
  },
  "restaurar": ["docker", "exec", "loja-db", "psql", "-U", "loja", "-d", "loja", "-f", "/massa/base.sql"],
  "limites": { "requisicoes_por_segundo": 25, "minutos": 10, "erro_maximo_percentual": 1 }
}
```

- `api.saude` é um endereço que responde 2xx quando o sistema está pronto. Sem rota pública, declare `api.saude_status` com o status esperado (como `401`), em vez de mudar a cópia. Um 401, 403 ou 404 repetido por 10 segundos encerra a espera com o endereço e o status.
- `produto`, `autorizacao`, `pasta_k6`, `fontes`, `api`, `versoes` e `limites` são obrigatórios.
- `original` é a referência. Aponte-a para uma cópia sem alterações, feita fora do produto, porque compilar e rodar grava arquivos na pasta.
- As outras versões são cópias iguais à original mais uma única mudança. Copie sem `.git`, `target`, `build` e `node_modules`; um `git clone` traz o remoto e a CLI recusa. Compile cada cópia antes de medir.
- `comando` é uma lista de argumentos, sem shell. Use os mesmos limites de memória e CPU nas duas versões. Inicie o programa direto (`java -jar`), não por `mvn` ou `gradle`, que podem deixar o backend vivo.
- `ambiente` declara o endereço completo do banco local de cada versão, na variável que o sistema usa: `jdbc:postgresql://...` ou `postgres://...`. Sem ela a CLI não sabe em que banco a carga cairia e recusa.
- `telas` é opcional e lista onde o frontend pode ser aberto ([prova pela tela](tela.md)). Inclua a pasta do frontend em `fontes`.
- `limites.minutos` vale por rodada.
- `limites.requisicoes_por_segundo` é um teto aplicado pelo k6 a todas as chamadas, inclusive ao login. Deixe a taxa planejada um pouco abaixo dele, senão pode haver requisição descartada.
- `segredos_k6` tem somente nomes de variáveis de ambiente. Os valores são lidos do processo e nunca gravados.
- A CLI entrega ao k6 `ENDERECO_API` e `ARQUIVO_RESUMO`; não os declare.
- `banco` hoje aceita PostgreSQL em contêiner. Sem banco identificado, a carga é recusada.
- `restaurar` recria a base inteira, com esquema, índices e histórico de migrações, e roda antes de cada rodada. Ele precisa desfazer o que uma cópia alterada criar. Se o sistema usa um cache externo, como o Redis, limpe-o aqui também: senão a segunda versão medida encontra o cache cheio e parece mais rápida. Se a restauração demora e o sistema só lê, sem cache externo, a prova rápida aceita `--restaurar-uma-vez`. A CLI recusa essa opção quando algo grava no banco.

## O que o ambiente precisa ter

- Contêiner do PostgreSQL iniciado com `-c shared_preload_libraries=pg_stat_statements` e porta publicada em `127.0.0.1`. O usuário de `banco` precisa poder criar a extensão. Sem isso não há contagem de consultas.
- Imagem `grafana/k6` já baixada. Se faltar, peça autorização para baixar.
- Porta da `api` livre. Confira antes; não encerre processo que você não iniciou.
- `pasta_k6_dentro_do_produto` só vale depois do aviso ao usuário, e apenas para arquivos k6.
