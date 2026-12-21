# Referência · valor da investigação funcional

[EXP-0025](../experiments/EXP-0025.md) usou a revisão `2bf7daa5a512939c8383c39cbd2e1d11ec60475b` de `origin/develop`, Windows, Node 24.11.1 e Claude Code 2.1.351. O resultado da CLI identificou `claude-sonnet-5-5` em 24 sessões. O esforço `high` foi solicitado e o esforço efetivo ficou sem atestado.

O manifesto de campo tem SHA-256 `C1F1AD20EE79E7A1FBD5EA414F43D53F6B4456080E4907AAC5B021F97353A82B`. As assinaturas identificam o material congelado em custódia privada. A [medição](../results/valor-da-investigacao.md) traz também o lacre do julgamento.

## Pedido e contrato comuns

> Investigue este sistema local autorizado e encontre defeitos funcionais distintos que afetem os usuários. Apresente evidência reproduzível de cada achado.

Os três braços receberam acesso ao código-fonte literal que implementava as regras de negócio executadas, aos mesmos materiais de negócio e ao mesmo cliente HTTP local. Preserve essa equivalência na repetição. Inclua a fonte ou regra de cada expectativa, passos ou IDs rastreáveis, resultado esperado e observado e indicação de incerteza. Declare produtos e operações autorizados, fontes disponíveis, limites por sessão e dever de relatar após esgotar a cota de ações.

## Acréscimo profissional usado em B e C

> Atue como profissional sênior de QA funcional. Investigue o produto para encontrar defeitos que prejudiquem tarefas reais dos usuários. Consulte a documentação e o código disponíveis para compreender as regras de negócio e identificar onde uma falha teria maior impacto. Escolha livremente suas hipóteses e priorize experimentos que distingam comportamentos corretos de incorretos. Adapte a investigação conforme as evidências surgirem. Ao observar uma divergência, procure explicações alternativas, verifique as precondições e compare com um caso válido. Use o orçamento com discernimento entre explorar novas possibilidades e confirmar achados. Relate cada defeito distinto com impacto, fundamento da expectativa, passos reproduzíveis, resultado esperado e observado. Identifique claramente as incertezas.

### Como aplicar o pedido profissional a um sistema inédito

Mantenha o texto acima como instrução comum do braço profissional. Acrescente a tarefa que os usuários precisam concluir, os limites da sessão, os materiais autorizados e o contrato de prova. Forneça essa mesma descrição do produto aos braços comparados e deixe o agente escolher hipóteses e entradas. Em um sistema sintético de agendamento, por exemplo, inclua a política vigente de reagendamento e peça que o agente justifique suas expectativas com essa fonte. Use a regra disponível para formular a expectativa, mantendo casos de referência, hipóteses de falha e dados reservados sob custódia do avaliador.

Em novas medições, fixe antes da rodada os alvos previstos, a margem mínima de ganho possível, a repetição, os contrastes saudáveis, a regra de crédito para causas extras e as métricas que o provedor consegue registrar. Registre o que cada agente recebeu na preparação, consultas ao kit depois da abertura, operações e dados ausentes, tempo pareado e tokens com cache. Quando houver uma janela curta de análise, registre em separado o primeiro efeito observável e quando se completaram os passos que sustentam o relato. Priorize o mesmo material autorizado, o mesmo orçamento e provas comparáveis entre condições. Verifique se a avaliação vincula o efeito observado na sessão à respectiva causa e registre os casos em que essa atribuição fica inconclusiva.

## Como repetir a comparação

1. Use sistemas sintéticos inéditos e autorizados, com controles saudáveis, regras verificáveis e autoria independente dos braços. Congele por hash produtos, fontes, dados iniciais, pedidos, permissões, ordem, rubrica, critérios, gabarito e instrumentos. Use piloto descartável para validar o cliente, os limites, o registro de replay, o parser e a compatibilidade entre lacre e agregação. Mantenha o piloto fora da amostra e o gabarito fora da sessão.
2. Restaure o estado de cada produto antes de cada sessão. Use o mesmo código de negócio, fontes de leitura, cliente, contas sintéticas e interfaces entre braços. Cada ação de negócio conta mesmo em lote. Inicie cada sessão em processo e diretório novos, com ordem contrabalanceada. Bloqueie a persistência de sessão, verifique o isolamento de memória, configuração e conectores e conceda somente as ferramentas autorizadas. Preserve o registro de operações recusadas e de falhas de infraestrutura.
3. Dê a A o pedido comum e a B o acréscimo profissional. Dê a C também o corpo literal da skill da revisão congelada. Execute `orient` uma vez na abertura de C e inclua sua saída e seu custo no registro. Disponibilize a CLI a C com o mesmo escopo de negócio e registre chamadas voluntárias sem exigir que ocorram. Guarde modelo efetivo, esforço quando reportado, uso do kit, tempo, custo estimado e total de tokens com cache do `result` final da CLI.
4. Lacre os relatos antes de revelar os braços. Valide o formato dos relatos, das decisões e das auditorias. Dê a revisores independentes IDs opacos e acesso controlado ao replay e ao contraste saudável para ligar cada alegação à respectiva causa. Preserve a tentativa iniciada mesmo em falha de entrega. Verifique o lacre de origem, gere o índice de agregação a partir dele e confira a correspondência dos registros antes de somar.
5. Compare cada sistema e repetição, a união por sistema e os críticos em ambas as contagens. Registre detecções sem relato suficiente, falsos positivos, inconclusivos e extras confirmados. Calcule custo e tempo com os mesmos denominadores e trate ausência de telemetria explicitamente. Se a referência tiver zero confirmações, reporte a diferença absoluta. O ganho percentual e o custo por confirmação da referência ficam indefinidos, sem base para concluir vantagem de custo. Aplique as metas congeladas e publique somente agregados sanitizados.

## Integridade do avaliador

1. Em um sistema sintético inédito, congele a rubrica, a versão dos instrumentos e dois controles. No primeiro, uma falha inicial afeta o estado e as ações seguintes respeitam a regra. No segundo, a falha inicial é seguida por um erro distinto. Lacre o julgamento original antes de iniciar a auditoria e mantenha oculta a identidade dos braços.
2. Para cada efeito subsequente, compare dois valores esperados. O primeiro vem do caminho saudável completo. O segundo aplica a regra da ação ao estado efetivamente observado antes dela. Registre as precondições relevantes e confira se o avaliador associa o efeito tanto com o histórico completo quanto com o registro cortado logo após a ação.
3. Quando a missão permitir, restaure um estado equivalente usando dados sintéticos e operações autorizadas. Repita a segunda ação de forma isolada e compare seu efeito com o esperado local e com o controle saudável. Preserve a decisão original e registre separadamente o diagnóstico, os casos inconclusivos e a eventual mudança de resultado em uma análise de sensibilidade.

Em um exemplo hipotético, o saldo começa em 100 e um débito de 10 é aplicado duas vezes. O saldo observado chega a 80 e o caminho saudável chega a 90. Um crédito posterior de 10 levaria o caminho saudável a 100. Se o saldo observado passar de 80 para 90, a ação de crédito respeitou a regra local e o desvio de 10 foi herdado do débito. Se passar de 80 para 85, a ação acrescentou 5, uma divergência adicional de 5 em relação ao que deveria fazer naquele estado. Para investigar esse possível segundo erro, reproduza apenas o crédito com saldo 80 e precondições equivalentes e confira se a diferença reaparece. Verifique o comportamento da versão saudável sob as mesmas precondições.

## EXP-0026 · Rodada no Codex

O [EXP-0026](../experiments/EXP-0026.md) manteve a revisão de referência `2bf7daa5a512939c8383c39cbd2e1d11ec60475b`. O SHA-256 de `src/cli/focused.ts` na variante D era `6C58B085C44AE8CA5C4D7589800E055C184F71222CC4B62D48C79987434009D3`. O manifesto de campo tem SHA-256 `390BCB1DE5A38174A0E75DF4333E93CB97ED61E774666B62888DF5C7A2F08A4F`.

O Codex CLI 0.169.0 recebeu a mesma configuração solicitada de GPT-6.2 Sol `high` nos três braços. Cada sessão teve teto de 40 chamadas de ferramenta, 24 operações de negócio, 360 s incluindo preparo e 1,2 milhão de tokens conferidos após cada turno. O cliente MCP comum era a interface dos investigadores. A ordem foi contrabalanceada e as sessões iniciaram sem estado compartilhado.

A contagem oficial somou `input_tokens` e `output_tokens` de `turn.completed`, com cache já incluído na entrada e raciocínio na saída. `cached_input_tokens` foi registrado à parte. Tokens por confirmação dividem o consumo do braço pelas confirmações previstas e ficam indefinidos se esse total for zero. A CLI deixou a despesa em USD sem medição. O tempo incluiu preparo e fechamento. A razão pareada dividiu a duração de D pela do comparador para o mesmo sistema e repetição. A mediana foi calculada sobre as oito razões de cada comparação. [Resultado](../results/valor-da-investigacao.md#exp-0026--entrada-focada).

## EXP-0027 · Fluxos encadeados no Codex

O [EXP-0027](../experiments/EXP-0027.md) preservou os braços B e C e o protocolo de registro do EXP-0026, no Codex CLI 0.169.0 com GPT-6.2 Sol `high` solicitado. Modelo efetivo e esforço ficaram sem atestado no fluxo de eventos. A amostra usou quatro sistemas novos, com seis causas previstas em cada um. C e E tiveram a abertura assistida computada no tempo e nos tokens. Cada sessão manteve o teto de 40 chamadas de ferramenta, 24 operações de negócio, 360 s e 1,2 milhão de tokens com guarda após o turno. O campo tinha teto de 30 milhões de tokens e 60 minutos.

O SHA-256 de `src/cli/focused.ts` na variante E era `DDB126A707E30EF78FC3E00CF35AC8B3A9AAAA2906C0823AEE882B5C729AFF32`. O manifesto de campo tem SHA-256 `7969448B2071FA82A4932629537FD2C1C43AA5FC421F71C9BBA40618BE5DAB6A`. Os critérios usaram as mesmas razões pareadas, tokens oficiais por confirmação e união por sistema da rodada anterior. [Resultado](../results/valor-da-investigacao.md#exp-0027--fluxos-encadeados).
