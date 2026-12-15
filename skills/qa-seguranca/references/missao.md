# Modelo de missão

Guarde o arquivo fora dos fontes do alvo. Campos obrigatórios exceto os marcados.

```json
{
  "alvo": { "nome": "Loja de teste (lab)", "versao": "1.0.0" },
  "autorizado_por": "Responsável pelo sistema",
  "executor": "Agente ou pessoa que executa",
  "periodo": { "inicio": "2026-01-01T00:00:00Z", "fim": "2026-01-31T00:00:00Z" },
  "intensidade": "seguro",
  "urls": ["http://127.0.0.1:8088"],
  "urls_container": ["http://gateway:8080"],
  "rede_docker": "rede-do-alvo",
  "fontes": ["./codigo"],
  "exclusoes": ["/admin/danger"],
  "limite_req_s": 5,
  "max_minutos_por_ferramenta": 10,
  "contato_parada": "responsavel@example.test",
  "autorizacao_escrita": "obrigatória fora do loopback: referência e data, ex. contrato 42 de 2026-01-10",
  "evidencias": ".qa/seguranca/loja"
}
```

- `intensidade`: passivo (só leitura de respostas), seguro (estático, dependências, varreduras não intrusivas) ou ativo (confirmação de injeção sem extração).
- `comando_reset` (opcional): comando que reinicia o laboratório; vale como passo de `poc.restauracao`.
- `urls_container`, `rede_docker`, `autorizacao_escrita` e `evidencias` são opcionais. Sem `urls_container`, os scanners alcançam o loopback do anfitrião por `host.docker.internal`. `rede_docker` deve ser uma rede de laboratório existente (nunca host, none ou bridge); `urls_container` precisa mapear para a URL em `urls` (mesmo host, host.docker.internal ou um serviço da rede) e `evidencias` fica dentro da pasta de trabalho.
- A CLI recusa autorização vencida, host fora do loopback sem registro escrito, nome ou host de produção, curingas, faixas e CIDR.
