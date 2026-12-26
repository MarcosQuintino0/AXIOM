# Evidências no painel AXIOM

Mostra como ver a prova de um teste e entregar o resultado para revisão. Funciona só no Mercado Demo e com as provas ligadas (`AXIOM_PROOFS=1`). Sem isso, o painel continua igual.

## Ver a prova de um caso

1. Abra a investigação.
2. Clique em **Ver evidência** ao lado da falha, ou escolha um caso no bloco **Evidências**.

A página mostra, nesta ordem:

| Parte | O que traz |
| --- | --- |
| Execuções | A original, a reprodução e a do revisor, quando existem |
| Esperado e obtido | A comparação feita pelo motor |
| Vídeo e imagens | A execução na tela do produto. Clique em um passo para ir ao momento dele |
| Dados antes e depois | O que mudou em cada venda, lido do laboratório |
| Requisições | O que a tela enviou e recebeu |
| Antes e depois da correção | A mesma verificação nas duas versões, quando há reteste |
| Origem e privacidade | Versão, ambiente, autor, data, prazo de guarda e anotações |

Quando falta algo, a página diz o motivo. Uma execução interrompida aparece separada e não vale como resultado.

## Entregar para revisão

Clique em **Revisar entrega**. Nessa página você pode:

- editar e copiar o resumo;
- marcar os anexos de cada caso;
- baixar em PDF, Word, texto ou pacote técnico;
- propor um teste permanente ou uma atualização da Biblioteca.

O botão de baixar salva o que está na tela e o arquivo leva só esse conteúdo. Se a prova mudou enquanto a página estava aberta, o painel avisa e mantém o seu texto.

Nada é enviado por essa página. Aceitar uma proposta registra a decisão neste computador e não muda a Biblioteca nem os testes. Um teste permanente só pode ser aceito depois de rodar com o resultado certo em cada versão.

## Preferências

Em **Configurações**, no bloco **Evidências dos testes**, escolha se quer guardar imagens, vídeo, casos aprovados, requisições e a repetição da falha. Defina também os dias de guarda e o espaço máximo. A proteção de dados está sempre ligada.

## Segurança

- Um arquivo só abre dentro da investigação dele, por um código criado pelo cofre. O conteúdo é conferido antes de cada envio.
- Outro produto recebe “não encontrado”.
- Toda mudança exige um formulário do próprio painel.
- O vídeo é servido por partes, para permitir avançar e voltar.

## Limites

- O avanço do vídeo foi conferido no Chromium. Outros navegadores não foram testados.
- O instante de cada passo no vídeo é aproximado.
- Sem JavaScript, a hora dos passos não funciona. O vídeo, as imagens e os arquivos continuam disponíveis.
