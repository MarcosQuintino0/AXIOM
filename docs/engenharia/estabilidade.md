# Estabilidade e verificações periódicas

O workflow de manutenção executa `npm run test:stability` com Chromium para
rodar duas vezes a mesma lista de testes. Cada arquivo usa um processo separado.
Localmente, reproduza apenas os casos afetados, sem repetir a suíte completa.

O relatório fica em `artifacts/engineering/stability.json` ou
`artifacts/engineering/stability-unit.json`. Uma falha seguida por sucesso
permanece registrada como intermitente. Testes desligados, resultados ausentes
ou falhas constantes também reprovam. Casos com mesmo caminho, linha e nome
recebem um número por ordem de chegada. Use nomes únicos para distinguir
testes parametrizados com a mesma localização.

Dois resultados iguais não eliminam a possibilidade de intermitência.
Ao encontrar uma diferença, reproduza com os mesmos dados e ordem. Verifique
relógio, concorrência, arquivos temporários e disponibilidade dos serviços
sintéticos. Conserve a falha inicial e a evidência da correção no PR.

O [workflow de manutenção](../../.github/workflows/engineering.yml) executa
também o [piloto de mutação](mutacao.md). Em PRs para main, usa o commit
proposto pela CI. A agenda semanal de segunda-feira às 06h18 UTC usa a
develop. A agenda e o acionamento manual no GitHub dependem da publicação
autorizada do workflow na branch padrão. Os comandos locais funcionam desde
a integração na develop. Nenhum deles executa modelos de IA.
