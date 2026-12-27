# Roteiro de extensão

Use este roteiro com a skill [qa-desenvolver](../../engineering-skills/qa-desenvolver/SKILL.md)
para acrescentar uma capacidade sem alterar o coordenador. O
[guia modular](modulos/README.md) traz o mapa global e os limites.

## 1. Localize a fronteira

Antes de editar, consulte os aprendizados com
`npm run engineering -- lessons SKILL TERMOS` e os
[ADRs](../arquitetura/decisoes/README.md). Escolha um único lugar para a regra.

| Mudança | Onde |
| --- | --- |
| Orientação ao modelo | A skill em `skills/`. |
| Regra de negócio do QA | A área em `src/modules/`. |
| Leitura de formato externo | Um adaptador na área ou em `src/context/`. |
| Política comum de sessão | O núcleo em `src/core/`. |
| Medição | `scripts/` e `evals/`. |

Não copie a mesma regra para vários prompts. A skill aponta para o comando que
aplica a regra.

## 2. Respeite as camadas

`src/cli` cuida da entrada e da saída, `src/core` dos limites e do estado,
`src/contracts` dos contratos compartilhados, `src/modules` dos métodos de área,
`src/context` da coleta e `src/tools` das operações. As dependências aceitas
estão em `quality/architecture-policy.json`. O runtime nunca importa código de
avaliação. Uma área consome o resultado público de outra. Ao mudar um contrato
ou limite compartilhado, registre um ADR com alternativa, custo e reversão.

## 3. Exemplo: leitura de recibo sintético

Use um checkout descartável com as dependências instaladas. Para este
exercício consulte os [ADRs](../arquitetura/decisoes/README.md) e rode
`npm run engineering -- lessons qa-desenvolver capability`.
Antes de copiar, rode `npm run lint:architecture`. Se passar, anote o hash
inicial de `quality/capabilities.json`. Não altere o coordenador,
a política nem os testes para incluir o exemplo.

O exemplo permanente fica em
[`tests/contracts/fixtures/receipt-reader`](../../tests/contracts/fixtures/receipt-reader/adapter.ts)
e é copiado para uma raiz temporária pelo
[teste de capacidades](../../tests/contracts/capabilities.test.ts). Ele não é
publicado.

1. Copie os dois arquivos da pasta do exemplo para uma pasta nova
   `src/modules/receipt-reader/`. Pare se ela já existir. Confira a
   declaração em `capability.json` com `id`, `version`, entradas autorizadas
   (produto, entrega, tentativa e recibos sintéticos), saídas (estado,
   referência da prova e lacunas), `uses`, `dependsOn`, `permissions` e `cost`.
   Inclua em `uses` as camadas importadas só para tipos.
2. Valide no adaptador. Um recibo de outra entrega é rejeitado. A ausência de
   recibo gera uma lacuna. Um recibo repetido não duplica o registro e um
   recibo conflitante é rejeitado. O adaptador não decide cobertura.
3. Após a cópia, rode `npm run architecture:index` antes do segundo lint. O
   índice passa a listar a capacidade sem edição no algoritmo central.
4. Execute o lint de arquitetura, a inspeção e o teste focal da seção 4.
   O índice deve crescer uma entrada e os testes devem passar.
5. Remova só a pasta criada no primeiro passo. Repita a geração do índice,
   o lint e o teste focal, incluindo o build para limpar os arquivos
   compilados. O hash do índice deve voltar ao valor inicial. Confira o
   diff e o desaparecimento de `dist/modules/receipt-reader`.

## 4. Comandos e saídas esperadas

| Comando | Saída esperada | Se falhar |
| --- | --- | --- |
| `npm run test:contracts` | Todos os testes aprovados, incluindo `capabilities.test.ts`. | Leia o caso citado e corrija a declaração ou o código. |
| `npm run lint:architecture` | `Source architecture verified. Capabilities: N declared.` | Cada linha traz arquivo e código. Use a tabela de códigos do [guia modular](modulos/README.md). |
| `npm run architecture:index` | A mesma mensagem e `quality/capabilities.json` atualizado. | O índice só é gravado sem pendências. Corrija primeiro as declarações. |
| `npm run inspect:architecture` | `Architecture: F files, N capabilities, 0 blockers, ...` e `artifacts/engineering/capabilities.json`. | Bloqueios seguem os mesmos códigos. |
| `npm run engineering -- quick 2` | Medição rápida dos arquivos do plano local. | Itere localmente. A CI do PR continua obrigatória. |
| `npm run antes-de-enviar` | Validação local antes do push. Aguarde a CI do PR antes da integração. | Siga os [controles de qualidade](qualidade.md). |

Para rodar só o teste focal, execute `npm run build` e depois
`node --import tsx --test tests/contracts/capabilities.test.ts`.

### Migração, desativação e reversão

- Migração compatível: aumente `version` e mantenha a leitura do formato
  anterior até que nenhum registro gravado dependa dele.
- Desativação: remova a declaração e regenere o índice. O código pode ficar
  enquanto houver consumidores. Sem declaração, a capacidade não aparece no
  índice.
- Reversão: abra um novo PR que remove a pasta e o trecho do índice. Não
  reescreva histórico.
- Reconciliação: registros já gravados pela capacidade continuam na área de
  QA. Releia-os pela versão anterior ou marque-os como lacuna. Nunca os
  promova a cobertura.

### Guia e código juntos

Atualize esta página no mesmo PR que muda declarações, códigos de falha ou
comandos. `npm run docs:check` verifica links relativos e
`npm run lint:architecture` verifica que o índice corresponde às declarações.
O CI confere o índice e executa o exemplo em `capabilities.test.ts`.
Quando o roteiro mudar, peça a quem ainda não o usou que siga os passos
sem dicas. Registre dúvidas, comandos e o hash antes e depois da remoção.

## 5. Feedback de uso

Um relato de uso vira um registro mínimo revisável, um cenário sintético aberto,
um experimento pelo [ciclo de medição](feedback.md) e um aprendizado com
evidência e limites. Nunca guarde chamados privados no repositório nem converta
exemplos conhecidos em reserva cega. A engenharia não altera regras do produto
automaticamente.

## Medir a contribuição

Compare pares com e sem a capacidade sob o mesmo orçamento, alternando a ordem. Ensaie leitura permitida, operação sem autorização e troca de produto. Confira efeitos no estado, custo das tentativas e prova por objetivo. Um erro de transporte interrompe o par. Uma dúvida real sobre a entrega vai ao QA. Registre a hipótese, a perda e as condições para repetir no [índice de aprendizados](../../evals/aprendizados/README.md). Veja a [decisão experimental](fase-2-2.md) antes de alterar o padrão.
