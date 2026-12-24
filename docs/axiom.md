# AXIOM · Central local de QA

O painel reúne chamados do Zoho Sprints, pipelines do GitLab.com e verificações de um laboratório HTTP local. Uma instância atende uma pessoa e um produto. O pacote continua com o nome QA Intelligence.

## Aparência e telas

O painel tem tema escuro e claro. O menu separa Trabalho, Testes e Sistema. O Panorama mostra primeiro o que precisa de decisão. As cores, os textos e as peças seguem o [design system](design-system.md), que deve ser lido antes de criar ou mudar uma tela.

O tipo de cada automação, como API ou Front-end, é deduzido do nome do projeto no GitLab. Um nome não reconhecido aparece como está. Isso só muda o rótulo e o ícone, nunca o resultado. Um projeto sem leitura aparece como Sem leitura e não conta como aprovado.

## Experimentar sem credenciais

Em um checkout com Node 24, execute `npm ci` para instalar e compilar. Inicie com `npm run axiom`. Abra o endereço de loopback impresso. Encerre o processo com Ctrl+C. Em caso de alteração dos fontes, execute `npm run build` antes de reiniciar.

1. Sem AXIOM_PROFILE, o painel abre a Clínica Demo. As atividades e os pipelines são fictícios. O laboratório é um servidor local separado, com cálculos que erram de propósito. O endereço do laboratório muda ao reiniciar.
2. Vá a Minhas atividades e abra o item 1842. Confira as condições de aceitação, o alvo e as verificações. Clique em Executar fluxo completo de QA. A aplicação consulta o laboratório duas vezes por cenário. O teto incorreto produz 140 no lugar de 150. Uma segunda aplicação do percentual produz 128 no lugar de 160.
3. Saia da página e retorne por Investigações. Selecione uma etapa anterior para ler sem seguir o progresso automático. Ver etapa atual volta ao acompanhamento. Pausar atua entre etapas. Cancelar interrompe a tentativa. Só uma execução por processo pode estar ativa.
4. Confira os passos e a revisão de consistência. Salve um rascunho e exporte o registro em Markdown. A AXIOM não publica comentários nem altera chamados. O rascunho é local e não muda o parecer.
5. O item 1843 verifica o controle saudável. O 1844 não tem versão, por isso o resultado é inconclusivo e nenhum teste é disparado.

## Perfil de um produto

Use apenas dados sintéticos e alvos de laboratório explicitamente autorizados. Guarde o perfil e o histórico em diretório privado fora da árvore Git e da reserva cega. Aponte AXIOM_PROFILE para um arquivo JSON local. Escolha uma pasta exclusiva em AXIOM_HOME ou use a pasta padrão `.qa-intelligence/axiom` do usuário. O arquivo axiom.db guarda dados em texto simples. Restrinja o acesso pelo sistema operacional. Não configure dados pessoais, tokens nos campos de negócio ou campos sensíveis. O serviço não tem autenticação multiusuário. Não publique a porta nem a encaminhe.

Exemplo fictício de perfil com IDs numéricos internos do Zoho. Substitua os identificadores antes de usar. A versão deve identificar os componentes efetivamente servidos ao laboratório.

```json
{
  "product": "Produto de ensaio",
  "base": "http://127.0.0.1:9100",
  "zoho": {
    "teamId": "111",
    "projectId": "222",
    "sprintId": "333",
    "host": "sprintsapi.zoho.com",
    "acceptanceField": "UDF_RTEXT1"
  },
  "projects": ["grupo/qa-api", "grupo/qa-web"],
  "items": [
    {
      "id": "444",
      "version": "web-12 + api-15",
      "changes": ["Cálculo e consulta de totais"],
      "coverage": ["Caminho simples"],
      "probes": [
        {"name":"Total com teto", "path":"/sample/combined", "field":"total", "expected":"150"}
      ]
    }
  ]
}
```

O operador fornece ZOHO_SPRINTS_ACCESS_TOKEN e GITLAB_TOKEN ao processo, com acesso de leitura aos itens e projetos autorizados. O perfil não deve conter as credenciais. A aplicação usa o adaptador existente do Zoho para consultar até 20 IDs, respeitando os limites de texto e critérios desse adaptador. A fila é o recorte explícito do perfil. O GitLab.com fornece até dez [pipelines por projeto](https://docs.gitlab.com/api/pipelines/) em até 12 projetos. A leitura ocorre ao iniciar e pelo botão Sincronizar. Confira Integrações se um token expirar ou uma fonte estiver indisponível. Uma lacuna não ativa dados de exemplo. O SHA da suíte não confirma a versão implantada.

Em cada item declare no máximo 12 verificações. Somente GET para o servidor indicado por `http://127.0.0.1:PORTA`, sem redirecionamento, autenticação, travessias, parâmetros de consulta ou comandos de shell. O campo superior da resposta JSON precisa ser um escalar. A comparação usa a representação textual de números, booleanos, nulo ou texto. Evite expectativas vazias. Respostas divergentes entre leituras, erros de transporte, campos ausentes ou falta de versão não provam uma falha repetível. Uma divergência idêntica nas duas leituras prevalece sobre outras lacunas. A aprovação se limita às verificações configuradas, não comprova todos os critérios do produto. A origem de mudanças e cobertura é declarada pelo operador.

## Assistência opcional

Com AXIOM_AGENTS=1, escolha Claude Code ou Codex por execução. Os clientes nativos precisam estar instalados no PATH e autenticados. O modo local permanece disponível. Uma escolha de IA envia título, descrição, critérios e mudanças ao cliente e ao serviço do respectivo fornecedor. Confirme que esse uso é permitido. Pode consumir a franquia ou gerar custo conforme a configuração do cliente. A aplicação não exige chave de API e não repassa tokens de integração no ambiente do processo filho.

A sugestão de riscos aparece em Impacto e Parecer. A IA não recebe permissão de editar arquivos de produto. Somente as verificações configuradas produzem observações. A revisão verifica consistência de registros, sem alegar reprodução independente por outro profissional. O agente não altera a expectativa. Redação do chamado, modelo e estado da automação não substituem evidência.

## Operação e recuperação

O servidor escuta em 127.0.0.1 em porta livre ou na AXIOM_PORT. Uma instância por pasta. Os registros são separados por produto e quadro. Para retirar o acesso a históricos antigos, troque também a pasta de dados. A lista mostra as 100 tentativas mais recentes. Se o processo cair, a tentativa permanece interrompida. Confira o histórico e inicie uma nova execução após revisar versão e dados. As fontes e verificações só são configuradas pelo operador no arquivo local. Para alterar o perfil, reinicie. Use uma pasta nova para cada laboratório com permissões diferentes.

O suporte atual cobre consultas ao Zoho e GitLab.com, dados de impacto e cobertura declarados, verificações HTTP locais e sugestões dos clientes. A execução de pipelines remotos, edição do produto, publicação de comentários, mutações de teste, alterações de estado e propostas remotas de código ficam fora desse fluxo. Consulte o [ADR 0068](arquitetura/decisoes/0068-axiom.md).

## Verificar em desenvolvimento

Execute `npm run check`. Para a rodada focada após compilar, use `node --import tsx --test "tests/unit/axiom-*.test.ts" tests/integration/axiom.test.ts tests/browser/axiom.test.ts`. Os testes dos conectores substituem a rede externa. O navegador usa um servidor de laboratório efêmero. Esses controles não comprovam homologação no quadro de uma equipe.
