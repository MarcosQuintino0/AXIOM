# Provas do Mercado Demo: gravação e guarda

O motor de investigações pode guardar uma prova de cada teste que executa. A prova mostra o que foi feito na aplicação de vendas, o que havia antes e o que ficou depois. Ela existe só no Mercado Demo, com dados sintéticos.

## Ligar

Abra o painel com `AXIOM_PROOFS=1`. Sem essa variável, nenhum navegador abre e nada é gravado. Cada execução gravada abre um navegador por alguns segundos, por isso a investigação demora mais. O tempo da gravação conta no limite de tempo da tentativa.

## O que é guardado

Cada prova pertence a uma execução: tentativa, caso, papel (executor ou revisor) e rodada. Ela guarda:

- a versão, a base e a geração do laboratório, conferidas no início e no fim;
- os dados criados para o teste;
- cada passo, com os registros da venda lidos do laboratório antes e depois;
- o esperado, o observado e o SHA-256 da evidência, igual ao do resultado da missão;
- telas, vídeo e requisições da API local, conforme as preferências;
- as lacunas, com o motivo em português.

Uma prova completa só aparece se a missão gravou um resultado com a mesma evidência.

## Quando algo dá errado

| Situação                                        | O que acontece                                                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| O navegador não abre ou cai                     | O teste segue sem imagem. A prova diz o que faltou                                                       |
| A resposta se perde ou o painel reinicia        | A parte já gravada fica como interrompida. A retomada lê o que já aconteceu e não reenvia a ação         |
| A versão muda durante o teste                   | Nada é escrito na versão nova. A tentativa termina sem conclusão e a execução não apoia nenhum resultado |
| O arquivo ou o resultado da missão foi alterado | O SHA-256 não confere. A mídia não é mostrada e o caso aparece como alterado                             |

## Reprodução da falha

O motor já repete com dados novos um caso que falhou. Quando a repetição falha de novo, com outra venda, a prova aponta para a falha original. Nenhuma execução extra é feita e a gravação original não muda.

## Preferências

| Preferência                                | Padrão                 |
| ------------------------------------------ | ---------------------- |
| Guardar telas (PNG)                        | Sim                    |
| Guardar vídeo                              | Sim                    |
| Guardar vídeo e imagens de casos aprovados | Sim                    |
| Guardar requisições da API                 | Sim                    |
| Gravar a repetição da falha                | Sim                    |
| Dias de guarda                             | 30, de 1 a 365         |
| Limite de espaço                           | 1024 MB, de 50 a 10240 |

A proteção de dados está sempre ligada. Credenciais, dados pessoais e pastas do computador são ocultados dos textos.

Ao fim do prazo, vídeos e imagens são apagados, com o aviso de que expiraram. Os dados da prova e o registro técnico dos passos (JSON) continuam. O mesmo vale quando uma pessoa apaga os vídeos e as imagens de uma investigação. O registro técnico é pequeno e conta no limite de espaço. Diminuir o prazo vale na hora para o que já existe. Aumentar não recupera o que foi apagado. Ao atingir o limite de espaço, a mídia nova não é guardada e a prova avisa. As antigas não são apagadas para abrir espaço.

## Limites

- O SHA-256 detecta alteração acidental ou descuidada. Quem controla o computador pode refazer o arquivo e o registro.
- A prova vale para o laboratório sintético. Ela não prova nada sobre produção.
- Uma queda do computador perde a gravação em andamento. O teste continua do último registro e a prova informa os passos que já tinham sido feitos.
