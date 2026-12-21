# Referência · descoberta em investigações dependentes de `qa explore`

## EXP-0021 e EXP-0022 · Motor e redução

[EXP-0021](../experiments/EXP-0021.md) e [EXP-0022](../experiments/EXP-0022.md) partem da mesma referência fixa `3ddbb664fbcb0eaed36631e2e874c0de563bde36`. A candidata de reuso foi congelada antes da confirmação pelo hash do src `309610a56580225904f75c773a93a7aba47739e1a7b568c9ca757e2f7a759068`. Dependências, Node e Playwright eram os mesmos nos braços, na mesma máquina.

| Braço | Motor | Redução |
| --- | --- | --- |
| A | referência | padrão |
| Z | referência | `maxShrinkRuns: 0`, configuração existente |
| B | candidata | padrão |
| E | candidata, só no EXP-0022 | `maxShrinkRuns: 0` |

Todos os braços usaram a mesma entrada declarativa, inclusive `when.reuse`, que a referência ignora. As sementes eram as mesmas e a cota era de 10 execuções por missão, com passos para os mesmos 10 roteiros. Manifestos de confirmação: `a71a3ea04848be94394ba53abc150ddd5378aa7e18f704612a5c30d109af7430` no EXP-0021 e `edff9adf58d25514c4aa3f12794315853cead7e413c09d404726021b279594f4` no EXP-0022. Laboratório, alvos, gabaritos e brutos ficam fora do repositório.

## EXP-0023 · Autoria da campanha

O [EXP-0023](../experiments/EXP-0023.md) parte do mesmo commit `3ddbb664fbcb0eaed36631e2e874c0de563bde36` e não executa o motor. Os braços diferem só no texto de qa-explorar entregue aos participantes, todos Sonnet 5.5 high. SHA-256 dos arquivos:

| Braço ou material | SHA-256 |
| --- | --- |
| A inicial e A intercalado · skill atual | `2befe6f25ef453562f8b8f691f2d8f3e3571a6617efe0ca061bb220bb0fe9daf` |
| B · skill atual com um parágrafo entre os passos 3 e 4 | `b99cd0af410db62932ec180f7caaddb62357ca1d4e273bc2382b0392d4d54f7d` |
| `docs/exploracao.md`, igual nos braços | `2135fd71c2d3f7705f0cb7517dd0bd272fe535ef5015829dc9ddaa99263e7b06` |
| Avaliador determinístico | `19405fdd87ca504aab3ae541a1284ce08c946e1f119106805264322b79d3f25e` |
| `src/modules/exploration-spec.ts` usado na avaliação | `d65cbcbfc526d8a09863d1082212caca1ed395fa94c71409f7156999e89339d0` |
| Instrução de entrega da fase pareada | `7ad0d42d878e341c2c3a44db30c767d8191a6f334956871d5c2e99a469731fb8` |

Retirar o parágrafo de B devolve exatamente A. Os pedidos da fase pareada são idênticos aos da inicial. Pedidos, respostas, rubrica e hashes por resposta ficam fora do repositório.

## EXP-0024 · Guia e cota de casos

O [EXP-0024](../experiments/EXP-0024.md) parte do mesmo commit `3ddbb664fbcb0eaed36631e2e874c0de563bde36`, com a mesma skill nos dois braços. Os braços diferem só em `docs/exploracao.md`. Os hashes são SHA-256 dos arquivos como foram materializados no Windows, com fim de linha CRLF.

| Braço ou material | SHA-256 |
| --- | --- |
| qa-explorar, igual nos braços | `2befe6f25ef453562f8b8f691f2d8f3e3571a6617efe0ca061bb220bb0fe9daf` |
| A · guia original | `2135fd71c2d3f7705f0cb7517dd0bd272fe535ef5015829dc9ddaa99263e7b06` |
| G · guia final | `24a1ec27cadfe5dc4cdb2c1f53deee80ff15e19af7f012bbd3a8d4ccdbe954ba` |
| Laboratório sintético, privado | `83ecf415b9155bab4b8252542d2b18da00cc39246b79b894027ce443d51f020c` |
| Rubrica dos contrastes | `6ffd965ce6e08ac1c86fd6d2596586c0aa49c0524f413bddd36dbbab521973f5` |
| Manifesto de congelamento | `821e0ee82bbdc059176a1aba327b18daf02f64d76837f4a5a2d8ac01de0074ab` |
| Despachos | `a61e6aece91695609a49109adcbbad33c637580fde44897ba8cc5f40bb2ff3a2` |
| Avaliador | `f60ae79319470c08275a1c64321a85e9a5adadca1964821cd1886280d34c12e0` |
| Agregador | `22cc07136c0f44094953e56128dacc1428ec0fbc3d7e73da97ea4c8386f0f253` |

Pedidos, cenários, gabaritos, respostas, hashes por resposta e brutos ficam fora do repositório.
