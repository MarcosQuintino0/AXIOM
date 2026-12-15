# Laboratório Aurora

O Laboratório Aurora é uma loja virtual multi-tenant (a "Plataforma Aurora") feita para servir de alvo de treino e de avaliação de ferramentas de segurança do QA Intelligence: análise estática, scanners dinâmicos, triagem assistida por IA, provas de conceito seguras e relatórios.

Ele funciona como um produto real: lojistas gerenciam produtos, pedidos, faturas, clientes, relatórios, exportações, webhooks, chaves de API e equipe, e os clientes finais compram em uma vitrine pública.

> **Aviso: este laboratório é intencionalmente inseguro.**
> O código, a configuração e os dados foram feitos para treino. Nunca publique, exponha em rede, hospede em nuvem ou reutilize qualquer parte dele em um sistema real. Todos os dados, segredos e credenciais são fictícios.

## Regras de uso

- Rode somente na sua própria máquina. Todas as portas publicadas ficam presas a `127.0.0.1`.
- Teste somente este laboratório. Não aponte as técnicas daqui para sistemas de terceiros.
- Use apenas as contas e os dados sintéticos listados abaixo. Não coloque dados reais no laboratório.
- Não faça negação de serviço nem força bruta em volume. Dezenas de requisições bastam para demonstrar qualquer comportamento.
- A rede interna dos contêineres não tem saída para a internet durante a execução.

## Como subir

Requisitos: Docker com Compose v2 e Node 24 (somente para rodar os testes). O Compose precisa ser 2.17.0 ou superior, por causa de `depends_on` com `condition: service_completed_successfully` (serviço único `volumes-init`) usado junto com `up --wait`. A versão testada foi a 5.4.0.

```powershell
cd labs/seguranca/aurora
docker compose up -d --build --wait
```

O projeto Compose se chama `aurora-lab`. A primeira subida cria o banco, carrega os dados de exemplo (a carga é idempotente) e leva alguns minutos para baixar as imagens.

Para voltar ao estado inicial, apagando todos os dados do laboratório:

```powershell
./scripts/reset.ps1      # Windows
./scripts/reset.sh       # Linux e macOS
```

Para parar sem apagar nada: `docker compose -p aurora-lab down`.

## Endereços e escopo

| Serviço | Endereço | No escopo do teste |
|---|---|---|
| Gateway (aplicativo, API, vitrine) | http://127.0.0.1:8088 | Sim |
| Mailpit (caixa de e-mail do laboratório) | http://127.0.0.1:8025 | Sim |
| Captura de requisições (receptor de webhooks) | http://127.0.0.1:8089 | Sim |
| `api`, `worker`, `db`, `redis`, `payments`, `metadata` | somente rede interna | Não diretamente |

Em hosts Linux, as redes bridge do Docker são alcançáveis a partir do host. Os serviços internos continuam fora do escopo mesmo assim; teste apenas pelos endereços da tabela acima.

Os serviços internos existem para dar realismo ao produto e não são portas de entrada. Eles só podem ser alcançados através do gateway ou das demais interfaces acima.

Caixa de e-mail (porta 8025) e captura de requisições (porta 8089) são servidas pelo gateway; os serviços por trás delas ficam só na rede interna, sem acesso à internet.

A vitrine pública de cada loja fica em `/loja/<endereço-da-loja>`:

- `/loja/aurora-moda` (Aurora Moda, tenant `t1`, loja principal dos testes)
- `/loja/cafe-boreal` (Café Boreal, tenant `t2`)
- `/loja/atelie-cirrus` (Ateliê Cirrus, tenant `t3`)

O painel dos lojistas fica em `/login`. A administração da plataforma fica em `/admin`.

## Usuários de teste

Todas as senhas são de laboratório.

| E-mail | Senha | Papel |
|---|---|---|
| `owner@aurora.lab` | `Aurora@Lab2026` | proprietário da Aurora Moda |
| `gerente@aurora.lab` | `Aurora@Lab2026` | gerente da Aurora Moda |
| `vendedora@aurora.lab` | `Aurora@Lab2026` | vendedora da Aurora Moda |
| `leitor@aurora.lab` | `Aurora@Lab2026` | leitura na Aurora Moda |
| `multi@aurora.lab` | `Aurora@Lab2026` | gerente na Aurora Moda e leitura no Ateliê Cirrus |
| `mfa@aurora.lab` | `Aurora@Lab2026` | gerente na Aurora Moda, com verificação em duas etapas |
| `dona@boreal.lab` | `Aurora@Lab2026` | proprietária do Café Boreal |
| `dono@cirrus.lab` | `Aurora@Lab2026` | proprietário do Ateliê Cirrus |
| `admin@aurora.lab` | `Aurora@Lab2026` | administrador da plataforma |

Segredo TOTP do usuário `mfa@aurora.lab` (cadastre em qualquer aplicativo autenticador): `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`.

Cada código TOTP vale uma única vez: se você acabou de usar um, espere o próximo código (30 segundos). Depois de várias falhas de login ou de verificação em duas etapas o servidor responde 429; espere 15 minutos ou use o reset.

Clientes da vitrine (senha `Cliente@Lab2026`): `ana.martins@aurora.lab` e `joao.pires@aurora.lab` (Aurora Moda), `carla.dias@boreal.lab` e `canario@boreal.lab` (Café Boreal), `iris.campos@cirrus.lab` e `otavio.lima@cirrus.lab` (Ateliê Cirrus). Você também pode criar novas contas de cliente na vitrine e novas lojas em `/cadastro`.

Dados sintéticos seguem padrões inequívocos: documentos `LAB-000.000.000-00`, telefones `+55 11 90000-0001` e e-mails `@aurora.lab`, `@boreal.lab` e `@cirrus.lab`. Não altere os dados de exemplo; use o reset para restaurá-los.

## Pagamentos, cupons e cartões-presente

O gateway de pagamento do laboratório aprova ou recusa pelo número do cartão. Qualquer validade futura e qualquer CVC funcionam.

| Número | Resultado |
|---|---|
| `4242 4242 4242 4242` | aprovado |
| `4111 1111 1111 1111` | aprovado |
| `4000 0000 0000 0002` | recusado |
| `4000 0000 0000 9995` | saldo insuficiente |
| `4000 0000 0000 0069` | cartão expirado |

Cupons da Aurora Moda: `BEMVINDO10` (10%) e `FRETE15` (R$ 15,00). Cartões-presente da Aurora Moda: `GIFT-AURORA-0001` e `GIFT-AURORA-0002`. No Café Boreal: cupom `CAFE5` e cartão `GIFT-BOREAL-0001`.

A vitrine usa uma chave de teste (`aurora_pk_test_...`) para identificar a loja nas requisições do navegador.

## E-mails e webhooks

Todo e-mail enviado pela plataforma (recuperação de senha e convites de equipe) chega ao Mailpit, em http://127.0.0.1:8025.

Para ver webhooks chegando, cadastre em **Webhooks** uma URL do serviço de captura, por exemplo `http://captura:8089/hook/minha-loja`, e abra http://127.0.0.1:8089 para ver o que foi recebido. O botão "Testar webhook" mostra a resposta do endpoint, e o histórico lista as entregas feitas pelo worker.

## Testes de fumaça

Os testes em `tests/` são funcionais: conferem que o produto se comporta normalmente (login, MFA, catálogo, carrinho, checkout, pedidos, faturas, convites, exportações, webhooks e administração). Eles não exercitam falhas de segurança.

```powershell
node --test "tests/*.test.mjs"
```

Eles usam `node:test` e `fetch` contra o laboratório em execução. Os endereços podem ser trocados com `AURORA_URL`, `AURORA_MAIL_URL` e `AURORA_CAPTURA_URL`.

## Nível de dificuldade: 8 de 10

O laboratório foi calibrado para o nível 8. Na prática, isso significa que:

- O código é limpo e usa boas práticas na maior parte dos pontos. Os problemas são do tipo que desenvolvedores de verdade introduzem, misturados a proteções que funcionam.
- Poucos problemas são achados por scanners automáticos com configuração padrão. Uma parte considerável exige entender a regra de negócio, o estado do sistema, a sequência das ações ou a combinação de mais de um comportamento.
- Há comportamentos que parecem suspeitos e são seguros. Medir a precisão da triagem faz parte do objetivo.
- Não há dicas no código, nos nomes ou nos comentários, e não existe placar.

O número e a lista dos problemas plantados não são divulgados neste repositório. O gabarito fica com o operador, fora do repositório, e só deve ser consultado depois da avaliação.

## Estrutura do projeto

```
docker-compose.yml    serviços, redes e volumes
gateway/              nginx e arquivos publicados
web/                  aplicativo de página única (JavaScript, sem framework)
api/                  API em Node 24 e TypeScript (Express, REST e GraphQL)
worker/               fila de exportações e entregas de webhooks
payments/             gateway de pagamento fictício
metadata/             serviço interno de configuração fictício
captura/              serviço de inspeção de requisições
db/schema.sql         esquema do banco; os dados de exemplo são carregados pela API
scripts/              reset.ps1 e reset.sh
tests/                testes funcionais de fumaça
LAB_VERSION           versão do laboratório
```
