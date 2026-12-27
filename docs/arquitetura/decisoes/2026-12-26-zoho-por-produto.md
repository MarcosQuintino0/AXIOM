# 2026-12-26-zoho-por-produto · Renovação do Zoho Sprints por produto local

Estado · Aceita · 2026-12-26

## Contexto

O cadastro de [produtos](0071-axiom-produtos.md) separa os históricos. O perfil por arquivo da [central](0068-axiom.md) usa um token de acesso fornecido pelo operador. Repetir a autorização a cada vencimento inviabiliza o uso diário. Um produto pode começar apenas com a conexão ao Zoho.

## Decisão

Para cada produto cadastrado, a AXIOM oferece o [fluxo de autorização Self Client](https://www.zoho.com/developer/oauth/self-client/authorization-code-flow.html) no Windows. A troca e a renovação usam o endereço fixo de contas zoho.com. O único recurso do Sprints consultado é a lista de equipes, com GET e sem seguir redirecionamentos. A resposta serve só para verificar o acesso. A ação manual de teste força uma renovação. A sincronização reutiliza o acesso em memória até perto do vencimento e tenta renová-lo uma vez quando expirado. Um código de autorização só serve para uma troca.

A tela local aceita as credenciais no corpo de uma requisição de mesma origem, com proteção contra envio por outro site e conferência do produto. Os erros não guardam o formulário. O cliente não envia a resposta bruta para a tela, os agentes, o histórico nem os registros de diagnóstico.

Após a validação, somente Client ID, Client Secret e token de renovação são gravados juntos em um arquivo protegido pela DPAPI do usuário atual do Windows. A proteção é vinculada ao identificador do produto. O acesso temporário permanece apenas em memória. Não há alternativa em texto aberto. A desconexão cancela operações daquele vínculo e remove os dados locais, sem revogar outros usos do mesmo aplicativo.

## Consequências

O painel é local e individual. Programas que já executam como o mesmo usuário do Windows não são isolados pela DPAPI. O identificador de produto não identifica o projeto remoto. Importação de chamados, seleção de projeto e outras regiões exigem decisões posteriores. Conexões de produtos registrados não alteram a leitura do perfil por arquivo. A inicialização pode ser limitada ao produto principal para evitar consultas a outras integrações.

Impacto MINOR compatível. Nenhuma permissão nova é entregue aos agentes.
