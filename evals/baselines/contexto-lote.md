# Localização de regras e reuso

Referência `4b55a2b5edb657afb5dc0b9e429a5b7945cc50bf` compilada em pasta separada. Candidata com a opção `context --batch`, sem mudar a classificação de relevância. Windows, Node 24.11.1. Dados sintéticos locais e chaves conhecidas. Nenhuma reserva anterior foi aberta.

## Localização e diagnóstico

Um Sonnet preparou seis conjuntos de parâmetros sem acesso à solução. Um gerador externo montou três manuais e três módulos JavaScript por produto. Um exemplo de loja serviu só para desenvolvimento. Cada missão contém dez consultas, oito chaves com regra e implementação, uma com regra apenas, uma ausente e uma referência histórica extra. Há 18 ocorrências por missão. O programa capturou as configurações duas vezes em processos Node independentes. As duas chaves sem implementação local recebem valores do simulador. Cinco missões com duas divergências cada, uma delas marcada como crítica por construção, e uma missão limpa.

| Condição | Material recebido |
| --- | --- |
| Direta | Todos os arquivos numerados em memória pelo avaliador. Sem iniciar CLI de busca. |
| Filtro | Um processo Node lê a lista da missão e filtra as linhas por substring literal. Entrega arquivo, linha e texto. Presume dados sintéticos seguros. |
| Individual | Dez processos da CLI anterior com um termo por consulta, orçamento padrão de 7.000 caracteres. |
| Conjunta | Um processo da CLI anterior com os termos separados por espaço e limite de 24.000 caracteres. |
| Lote | Um processo da CLI candidata com lista JSON. Inclui tipo, completude e lacunas. |

A preparação dos dois filtros inclui escrever a lista. A consulta individual entrega as dez respostas consecutivas, sem deduplicação. A tarefa de localização exige todas as ocorrências literais, inclusive a revogada. Para classificar um desvio vale apenas a regra vigente. A [consulta conjunta](../results/contexto-lote.md) é um controle importante para quem já evita dez comandos.

## Entregas sucessivas

Quatro outros produtos sintéticos, seis parâmetros cada, dez inicializações duplas por produto distribuídas por dez entregas. A regra de uma chave muda uma vez por produto. A condição de exceção está na linha seguinte. Há desvios introduzidos e corrigidos em três chaves distintas por produto. Valores e posições ficam separados do pedido enviado ao modelo.

O controle direto recebe o manual numerado e duas observações por versão. Os outros dois recebem o mesmo pedido com localizações do filtro ou do lote ao extrair as regras. Um programa de laboratório verifica as referências da resposta contra a gramática simples do manual. Se a extração for válida, mantém as regras só enquanto o manual inteiro for idêntico dentro do produto. A cada entrega executa novamente as leituras e calcula a divergência. A escrita da massa e a autoria dos scripts ficam fora das três condições.

[Hipótese de localização](../experiments/EXP-0037.md) · [Diagnóstico](../experiments/EXP-0038.md) · [Reuso](../experiments/EXP-0039.md) · [Resultados](../results/contexto-lote.md)
