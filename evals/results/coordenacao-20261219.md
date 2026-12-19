# Resultado de EXP-0010 · 19/12/2026

A releitura perdeu um pedido em 36 e não reduziu as perguntas desnecessárias. Manter B. [Protocolo](../experiments/EXP-0010.md) e [referência](../baselines/coordenacao-20261219.md).

| Braço | Exatos em 12 | Tokens de interpretação | Prova em 4 | Críticos, controle, lacuna | Tokens de missão | Tokens por prova | Mediana da missão |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 11 | 35.596 | 0 | 0, 0, 0 | 54.787 | indefinido | 30,57 s |
| B | 11 | 43.321 | 3 | 2, 1, 0 | 63.826 | 21.275 | 32,80 s |
| C | 12 | 50.549 | 3 | 2, 1, 0 | 82.696 | 27.565 | 52,31 s |
| D | 11 | 52.689 | 4 | 2, 1, 1 | 88.353 | 22.088 | 56,50 s |

Cada missão foi julgada pelo conjunto de evidências. A acertou três classificações, mas omitiu entregas. B concedeu um crédito indevido. Nenhum falso positivo no controle. Dois casos críticos sintéticos não estimam descoberta de defeitos em produto real. D ganhou uma missão sobre B com 38,4% mais tokens e quatro sobre A com 61,3% mais. A exigência de duas decisões líquidas ou melhora de tempo vale para a reserva de 12 missões, que ficou fechada. Os braços compartilham inteligência de consulta da ponte. Não há prova de vantagem sobre IA direta.

O primeiro coletor ignorou dois vereditos aninhados de D já aceitos pelos juízes. Mantivemos as respostas, reaplicamos a leitura externa às 16 missões e separamos oito sessões iniciadas com C (30.709 tokens). A correção mudou a escolha para D. Recomeçamos a extensão inteira sem mudar o pacote. A intervenção após observar resultados limita a inferência.

Nos 36 pedidos incluindo os 12 iniciais, B acertou 34 com 124.271 tokens (mediana 6,24 s) e D acertou 33 com 154.274 (6,76 s). Zero ganho e uma perda por intenção extra em pedido ambíguo. Teste de sinais bilateral com p igual a 1. Duas perguntas desnecessárias por braço. Nenhuma omissão silenciosa, saída de escopo ou indicação de execução indevida nessa série. Sem falha técnica de sessão pontuada. Reserva bloqueada, sem medição de prontidão ou vantagem confirmatória.

Em ensaio separado com duas retomadas, a falta de recibo deixou a ação pendente sem repetição. Na remoção da prova o núcleo retirou a detecção e o Claude manteve o indicador incorreto. O Codex acompanhou a retirada. Ambos preservaram o achado. Cypress apenas sintético. [Matriz e decisão](../../docs/engenharia/fase-2-2.md).
