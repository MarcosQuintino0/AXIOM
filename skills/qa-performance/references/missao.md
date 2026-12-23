# Modelo de missão

Guarde o arquivo fora das fontes. Caminhos relativos partem da pasta em que o comando roda. Campos desconhecidos são recusados.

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
  "ambiente_k6": { "USUARIO_CONSULTA": "consulta@loja.test", "SEGUNDOS_DE_MEDICAO": "60" },
  "segredos_k6": ["SENHA_API"],
  "banco": { "tipo": "postgresql", "conteiner": "loja-db", "base": "loja", "usuario": "loja" },
  "versoes": {
    "original": {
      "descricao": "Código atual",
      "pasta": "../loja-backend",
      "comando": ["java", "-jar", "../artefatos/original.jar"]
    },
    "lote": {
      "descricao": "Itens carregados em lote",
      "pasta": "../copias/loja-lote",
      "comando": ["java", "-jar", "../artefatos/lote.jar"]
    }
  },
  "restaurar": ["docker", "exec", "loja-db", "psql", "-U", "loja", "-d", "loja", "-f", "/massa/base.sql"],
  "limites": { "requisicoes_por_segundo": 20, "minutos": 30, "erro_maximo_percentual": 1 }
}
```

- `produto`, `autorizacao`, `pasta_k6`, `fontes`, `api`, `versoes` e `limites` são obrigatórios.
- `original` é a versão de referência, somente leitura. As outras versões ficam em cópias fora das fontes e sem remoto Git.
- `comando` é uma lista de argumentos, sem shell. Gere o executável do original sem escrever dentro das fontes: compile uma cópia sem alterações se o projeto gravar a saída na própria pasta.
- `segredos_k6` tem somente nomes de variáveis de ambiente. Os valores são lidos do processo e nunca gravados.
- A CLI entrega ao k6 `ENDERECO_API` e `ARQUIVO_RESUMO`; não os declare.
- `banco` é opcional e hoje aceita PostgreSQL em contêiner. Sem banco identificado, a carga é recusada.
- `pasta_k6_dentro_do_produto` só vale depois do aviso ao usuário, e apenas para arquivos k6.
