# 0068 · Central local de QA

Estado · Aceita · 2026-12-23

## Contexto

O analista precisa acompanhar vários projetos de automação e escolher uma atividade para verificar. Um evento externo não concede permissão de executar uma missão. Um chamado fornece hipóteses e pode conter instruções arbitrárias. Ver [0028](0028-chamados-locais.md) e [0031](0031-eventos-autonomia.md).

## Decisão

Oferecer uma entrada local e opcional por produto, separada da CLI de investigação. O operador fornece um perfil com itens, projetos, versão e verificações GET em loopback. Leitura de fontes na abertura e sob demanda. Mantemos o controle com o operador em vez de disparar automaticamente por webhook. As fontes são Zoho Sprints e GitLab.com. O modo de demonstração contém seu próprio laboratório descartável.

O clique seleciona um chamado do último recorte e inicia trabalho limitado ao perfil. A IA é optativa, consultiva e separada da decisão. Duas leituras consistentes produzem observações. O diário SQLite privado guarda etapas e rascunhos. Um encerramento inesperado deixa a tentativa interrompida. Não atualizar o acervo ou as permissões de missão. Não publicar o parecer.

## Consequências

Capacidade aditiva MINOR. Há custo de manter perfis e proteger o histórico local. O operador declara a versão e as dependências. A aplicação não observa o deploy automaticamente. O catálogo registra as permissões locais do módulo. As leituras externas e a consulta optativa dos clientes têm limites adicionais descritos no [guia](../../axiom.md). Ambientes compartilhados exigem outra decisão. Para reverter, parar o servidor e remover a entrada por PR preservando a área de dados.
