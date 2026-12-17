# 0013 · Origem da prova por camada

Estado · Proposta · 2026-12-17

## Contexto

Uma sessão assistida pode medir o servidor e a interface. Dois critérios podem exigir o mesmo valor. Ao vincular a mesma comparação de API aos dois, o mapa aceitou a execução como prova de tela. A revisão do vínculo e a coincidência do enunciado não demonstram onde o valor foi observado.

## Decisão

Ao importar uma sessão no mapa, identificar a origem do operando observado no passo da comparação. Uma leitura direta do DOM pertence ao frontend. Para uma referência salva, usar a última captura com esse nome anterior ao passo, pelo mesmo resolvedor do planejamento. Leituras de interface pertencem ao frontend. Leituras de API, banco ou do campo de status da resposta em uma espera de rede pertencem ao backend. O estado do controlador de rede e capturas de origem ambígua ficam sem crédito. A classificação não substitui a validação da comparação, da execução ou da entrega.

Rejeitar o vínculo incompatível sem invalidar outro vínculo sustentado pela sessão. Para comprovar as duas camadas, exigir duas observações comparadas. Manter as regras de revisão de declarações externas, que não contêm o plano de uma sessão.

## Consequências

Mapas regenerados podem perder cobertura antes atribuída por engano. As sessões e catálogos permanecem legíveis sem migração. O revisor continua responsável por conferir se a comparação mede a regra pretendida. Uma resposta da API, por exemplo, não demonstra por si só persistência. Cada nova origem exige classificação e testes antes de receber crédito. Rever quando uma captura puder distinguir origens hoje ambíguas.
