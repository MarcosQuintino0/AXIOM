# Laboratório de QA funcional

O laboratório serve para reproduzir sintomas, explorar regras de negócio e comparar versões da skill em condições conhecidas. Um teste pode alterar dados sintéticos pelas interfaces permitidas. Os arquivos do frontend e do backend permanecem somente para leitura, inclusive durante o preparo e a restauração.

## 1. Delimite a missão

O operador escolhe uma aplicação própria ou com autorização explícita para teste. Registre na área de QA a origem da aplicação, a versão, quem autorizou o ensaio, a instância local, as operações permitidas e os limites de uso. Para software de terceiros, identifique a distribuição ou revisão usada no laboratório. A autorização da cópia local não se estende ao serviço público.

Use uma pasta de missão separada dos fontes. Copie o [modelo de missão](../examples/mission.example.json) para essa pasta como `mission.json`. Mantenha `authorized` em `false` até confirmar o escopo e preparar os dados. O registro administrativo e o gabarito ficam fora dos arquivos entregues ao investigador.

| Campo | Como preencher |
|---|---|
| `mode` e `prompt` | Use `ticket` para um sintoma com critérios de aceite ou `explore` para uma área funcional. Descreva o que se pode consultar e alterar pelos fluxos da aplicação. |
| `environment`, `url` e `version` | Use `lab`, o endereço da instância local e a versão realmente instalada. |
| `setup` | Identifique a massa sintética, o estado inicial observável e como o operador pode restaurá-lo. Omita segredos e pistas sobre a solução. |
| `sources`, `documents` e `repositories` | Inclua somente material de leitura permitido para essa missão. |
| `budget` | Defina o máximo de experimentos, passos e minutos. Consulte os [limites de execução](plataforma.md). |

**O que a CLI confere.** A [política da missão](../src/core/policy.ts) aceita HTTP ou HTTPS com host `localhost`, `127.0.0.1` ou `[::1]`, sem credenciais na URL. Exige ambiente `lab`, autorização declarada, modo válido, instrução preenchida e limites positivos.

**O que cabe ao operador.** Confira a autorização real, a origem dos dados e o isolamento da instância. Um serviço local pode enviar e-mails, acionar integrações ou gerar cobranças reais. Use uma instância de teste com esses efeitos desativados ou simulados. Se faltar uma condição, registre o bloqueio e prossiga com verificações independentes que estejam autorizadas. Veja os [limites da arquitetura](architecture.md).

Para não sobrecarregar o computador, o laboratório pode rodar em [outra máquina do operador](engenharia/laboratorio-remoto.md). O túnel mantém o endereço em `127.0.0.1`.

## 2. Prepare e restaure os dados

Se uma sessão de IA for subir contêineres ou medir tempo, peça a vaga pela [fila do laboratório](engenharia/fila-laboratorio.md) com `npm run lab`.

1. Crie dados fictícios na área do laboratório por uma rotina de preparo autorizada ou pela interface de teste. Reserve uma massa por sessão quando ações de um investigador puderem alterar o resultado de outro.
2. Registre uma leitura inicial verificável. Por exemplo, o item de teste possui cinco unidades disponíveis, sem reservas ativas.
3. Execute o controle e a variação em condições comparáveis. Preserve a sequência quando o histórico de ações for parte da hipótese.
4. Antes de uma repetição independente, o operador restaura os dados pela rotina do laboratório ou fornece uma instância descartável equivalente. Confira novamente o estado inicial. Abrir outro navegador pode manter o estado do servidor.
5. Se uma execução parar após gravar dados, confira o estado antes de repetir. Quando não for possível restaurar a precondição, registre a tentativa como inconclusiva e explique o motivo.

## 3. Investigue e guarde as evidências

Na raiz do QA Intelligence, execute `node src/cli.mjs --root PASTA orient`, substituindo `PASTA` pelo diretório da missão. Use o [roteiro da skill](../skills/qa-investigar/SKILL.md) para escolher uma hipótese, justificar a expectativa e comparar o resultado com um controle. Consulte as [categorias funcionais](defeitos-funcionais.md) para escolher a próxima variação.

Ao fechar a sessão, registre o que foi observado, o que ficou pendente e as explicações descartadas. Preserve os planos, resultados, erros, capturas e relatórios em `.qa/` na pasta da missão. Restrinja o acesso e revise os dados antes de compartilhar. As autorizações concedidas pelo usuário também valem para subagentes.

## 4. Avalie a skill sem revelar a resposta

- **Antes da sessão**, o avaliador separa casos de desenvolvimento e de reserva. Registra em privado a origem de cada defeito, sua gravidade, o sintoma esperado e as versões reproduzíveis. Verifica se o adaptador expõe a operação e o efeito necessários.
- **Durante a sessão**, o investigador recebe apenas a missão, o cliente e os materiais permitidos. Guarde o gabarito, a correção e os resultados anteriores fora do alcance dele. Registre falhas de preparo, interrupções e sessões sem achados.
- **Após fechar os relatos**, um revisor independente confere a regra e reexecuta o cenário em instâncias restauradas das versões afetada e corrigida, quando disponíveis. Uma divergência nas duas versões exige análise do contrato, do cenário e dos valores observados.

Compare as [versões da aplicação](comparacao.md) para verificar uma correção. Para saber se a **skill** melhorou, compare os investigadores nas mesmas missões conforme os [critérios de excelência](criterios-excelencia.md). Guarde casos individuais e gabaritos fora deste repositório.

## Saldo antes da execução

Use `preflight` com o JSON de `run` para conferir o custo em passos antes de executar. O limite da missão continua valendo para o plano expandido e para o replay. Em `budget`, `reserveTokens` é opcional e deve ser um inteiro não negativo. Uma reserva positiva exige `maxTokens` maior e uma primeira leitura de `usage` antes do ensaio. Atualize o consumo acumulado de cada agente a cada chamada. O saldo desconta o consumo informado e a reserva. A ferramenta depende dessa informação e não interrompe uma chamada externa em andamento.
