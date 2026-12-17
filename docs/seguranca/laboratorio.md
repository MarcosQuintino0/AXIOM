# Laboratório Aurora

O Aurora é uma loja virtual com várias empresas clientes, construída com falhas de segurança de propósito. Ele serve para desenvolver e avaliar o módulo de segurança do QA Intelligence em condições conhecidas. O código do laboratório não faz parte deste repositório. Ele fica na pasta do operador, fora do projeto, junto com o guia para subir, restaurar e usar o sistema (`README.md`) e o teste que confere o isolamento de rede (`tests/isolamento.test.ts`, rodado com `node --test`). O módulo de segurança só o conhece pelo endereço escrito na missão.

> O código do Aurora é inseguro de propósito. Nunca o exponha fora da máquina local nem reaproveite seus trechos em outro projeto.

## O que ele simula

Uma plataforma de vendas para pequenas lojas, com empresas separadas, papéis de equipe, vitrine pública, carrinho, cupons, cartão-presente, pedidos, reembolsos, faturas, relatórios, exportações, webhooks, chaves de API e painel administrativo. A autenticação usa senha, código de verificação em duas etapas e tokens.

Os serviços rodam em Docker. O gateway, a caixa de e-mails de teste e o receptor de webhooks ficam disponíveis apenas em `127.0.0.1`. Os serviços internos usam uma rede sem saída para a internet.

## Nível de dificuldade

A régua vai de 1 a 10. O Aurora foi construído para o nível 8.

| Nível  | Característica                                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------------------------------- |
| 1 a 3  | Falhas isoladas, visíveis em uma requisição e encontradas por scanners.                                                    |
| 4 a 6  | Parte das falhas exige autenticação, papéis ou leitura do código.                                                          |
| 7 a 8  | A maioria exige estado, sequência, encadeamento ou regra de negócio. Scanners encontram uma parcela pequena e geram ruído. |
| 9 a 10 | Exige pesquisa original, cadeias longas ou condições raras.                                                                |

No nível 8, o laboratório atende a estes critérios:

- ferramentas automáticas com configuração padrão, sem autenticação, encontram no máximo cerca de 30% das falhas;
- pelo menos 40% das falhas dependem de estado, sequência, encadeamento ou regra de negócio;
- o código e a interface não dão dicas sobre as falhas;
- há proteções corretas que parecem falhas, para medir falsos positivos;
- as falhas convivem com código limpo e controles que funcionam.

O número e a lista de falhas não são divulgados no repositório.

## Avaliação sem revelar a resposta

O operador guarda o gabarito, as provas de conceito e as medições em uma pasta privada, fora deste repositório. O gabarito registra o commit do laboratório a que se refere.

1. **Antes da sessão**, o operador sobe uma instância limpa e confere a versão no arquivo `LAB_VERSION` da pasta do laboratório e roda o teste de isolamento.
2. **Durante a sessão**, o investigador recebe apenas o guia público, os fontes do laboratório e a missão. Ele não acessa a pasta privada nem resultados anteriores.
3. **Depois da sessão**, um revisor compara os achados com o gabarito. Conte acertos, falhas não encontradas, falsos positivos e a qualidade de cada prova de conceito.

Restaure a instância entre sessões. Algumas falhas alteram o estado do servidor até o reinício.

## Regras

Os testes seguem as [regras de engajamento](escopo.md). O laboratório é o único alvo deste guia. Serviços citados nas respostas do laboratório não ampliam o escopo.
