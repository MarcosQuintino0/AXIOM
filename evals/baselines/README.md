# Referências

Esta lista é histórica e não recebe linhas novas: os arquivos novos aparecem na [pasta](.).

- [Cinco prioridades da investigação](cinco-prioridades.md)
- [Leitura conjunta de fontes curtas](leitura-conjunta.md)
- [Relevância e sequências de investigação](relevancia-descoberta.md)
- [Pedido simples e investigação com histórico](pedido-simples.md)
- [Custo do catálogo, da orientação e do cache](custo-investigacao.md)
- [Recursos de investigação em dez entregas](recursos-investigacao.md)
- [Uso de ferramentas na investigação](uso-investigacao.md)
- [Canais de investigação e custo da sessão](canais-investigacao.md)
- [Referência de engenharia do laboratório operacional](aceite-laboratorio.md)
- [Calibração de atendimentos sucessivos](continuidade-laboratorio.md)
- [Representação de listas em investigações](tabelas-investigacao.md)
- [Leitura de trechos e de dois passos](contexto-verificavel.md)
- [Consultas e investigação em missões e entregas](fluxo-investigacao.md)
- [Descoberta e custo de dez entregas](valor-acumulado.md)
- [Localização de regras e reuso](contexto-lote.md)
- [Consulta depois de planejar](continuidade.md)
- [Triagem complementar de divergências entre versões](triagem-entre-versoes.md)
- [Recombinação de trajetórias de uso](recombinacao-de-trajetorias.md)
- [Trajetórias anteriores na descoberta funcional](trajetorias-anteriores.md)
- [Observação de estados sem acesso à fonte](observacao-sem-fonte.md)
- [Observação de estados em sequência](observacao-estados.md)

- [Valor da investigação funcional](valor-da-investigacao.md)

- [Descoberta em investigações dependentes, autoria da campanha e cota de casos](descoberta-dependente.md)

- [Pacote completo e investigação livre](pacote-f34.md)

- [Seleção e recebimento na investigação](recepcao-f33.md)

- [Entrada e prova na investigação funcional](entrada-funcional.md)

- [Recuperação antes da investigação](busca-retomada.md)

- [Localizar regras a partir de pedidos](busca-f31.md)

- [Seleção de caminhos em investigação funcional](investigacao-f3.md)

- [Prontidão da operação nativa](prontidao-20261219.md)

- [Auditoria de evidências e missões por área](confiabilidade-20261219.md)

- [Referência instalada para coordenação](coordenacao-20261219.md)

- [Entrada e prova na Fase 2.1](operacao-20261219.md)

## Entrada e evidência em 18/12/2026

O [EXP-0008](../experiments/EXP-0008.md) congelou a referência `890e1537c68e405b3bb0a8ae28dedecdf198130b`, Node 24.11.1, pacote 0.1.0-dev.1 e lockfile SHA-256 `b0366f6b4ac6a919413915e254d6d06de5e870c553a74696292751e4ddb6b374`. O conjunto inédito é privado. A referência foi instalada em pasta separada antes da comparação.

## Acervo por entrega em 17/12/2026

O [EXP-0006](../experiments/EXP-0006.md) parte de `fdce50d8cabb904dcffb8c03b81b9de30ecf40f7`, pacote 0.1.0-dev.1, Node 24.11.1 e SHA-256 do lockfile `b0366f6b4ac6a919413915e254d6d06de5e870c553a74696292751e4ddb6b374`. Recuperar as skills e ferramentas da mesma revisão. Fixar modelo e esforço no manifesto de cada comparação antes de executar. Não atribuir medições de uma árvore em alteração à referência.

## Suíte completa em 17/12/2026

O segundo estágio do [EXP-0005](../experiments/EXP-0005.md) parte de `9d77c2ddd9432f6a14f0fbc97f2c36f41ded62c6`, 184 arquivos e 1.304 testes por SO. No [PR 30](https://github.com/MarcosQuintino0/QA-inteligence/pull/30) foram 858 s no Linux, 598 s no Windows, 31 s nas skills. O tempo das etapas de suíte foi 712 s com cobertura no Linux e 444 s no Windows. É um histórico para contexto. A comparação direta executa os dois braços na mesma revisão limpa.

## Engenharia em 17/12/2026

[EXP-0005](../experiments/EXP-0005.md) parte da develop `70c8424b3a13966342f0c5d863ee190e1149e165`, versão 0.1.0-dev.1. Windows, Node 24.11.1, SHA-256 local de package-lock.json `b0366f6b4ac6a919413915e254d6d06de5e870c553a74696292751e4ddb6b374`. Eram 182 arquivos, executor serial. O PR 29 de mesma árvore teve 1.296 testes em cada SO. A cada comparação rodar novamente a referência serial no mesmo SHA da candidata, incluindo os testes novos.

Registre o commit completo, versão da skill, configuração, modelo, esforço e limites comuns de comparação. Separe o estado da ferramenta da versão das aplicações de laboratório.

O commit `5d8c719964c75b03b42897eb603ef52dba1eba80` preserva a investigação 43.1. É uma referência histórica. Para uma nova avaliação, confirme a base vigente e os parâmetros reais.

## Investigação congelada em 14/12/2026

O [resultado dos pilotos](../results/investigacao-20261214.md) identifica a referência selecionada. O [patch textual](investigacao-20261214.patch) contém apenas as diferenças dos fontes, das skills e da documentação em relação à revisão histórica acima. O [manifesto](investigacao-20261214.json) fixa a base, o patch normalizado em LF, as exceções de fim de linha da medição original em Windows e as assinaturas SHA-256 dos cinco componentes. O arquivo de dependências travadas acompanha a base. Dependências instaladas, gabaritos, produtos e sessões ficam fora da cópia.

### Recuperar a versão medida

Para reproduzir a referência, execute o trecho abaixo com Python 3.10 ou superior na raiz do repositório com o histórico completo. Ele extrai uma cópia em pasta temporária nova e verifica todas as assinaturas antes de imprimir o caminho. A árvore segue a ordenação dos pares de caminho relativo no Windows e SHA-256 do conteúdo. Nunca aplique esse patch na árvore de trabalho atual.

```python
from pathlib import Path
from hashlib import sha256
import io, json, subprocess, tempfile, zipfile

stem = Path("evals/baselines/investigacao-20261214")
meta = json.loads(stem.with_suffix(".json").read_text(encoding="utf8"))
patch = stem.with_suffix(".patch").read_bytes().replace(b"\r\n", b"\n")
def digest(data):
    return sha256(data).hexdigest()

if digest(patch) != meta["patchSha256"]:
    raise ValueError("Unexpected patch")
out = Path(tempfile.mkdtemp(prefix="qa-baseline-"))
git = ["git", "-c", "core.autocrlf=false"]
archive = subprocess.check_output(git + ["archive", "--format=zip", meta["base"], *meta["sha256"]])
zipfile.ZipFile(io.BytesIO(archive)).extractall(out)
subprocess.run(git + ["apply", "--unidiff-zero", "--whitespace=error", "-"],
               input=patch, cwd=out, check=True)
for path in out.rglob("*"):
    if path.is_file():
        exceptions = meta["lfExceptions"].get(path.relative_to(out).as_posix(), [])
        if exceptions != "LF":
            lines = path.read_bytes().split(b"\n")
            for i in range(len(lines)-1):
                if i not in exceptions:
                    lines[i] += b"\r"
            path.write_bytes(b"\n".join(lines))
for name, expected in meta["sha256"].items():
    path = out / name
    if path.is_dir():
        files = sorted([str(f.relative_to(path)).replace("/", chr(92)), digest(f.read_bytes())]
                       for f in path.rglob("*") if f.is_file())
        data = json.dumps(files, separators=(",", ":"), ensure_ascii=False).encode()
    else:
        data = path.read_bytes()
    if digest(data) != expected:
        raise ValueError(name)
print(out)
```

Para usar a referência histórica, execute `npm ci` na pasta impressa e use `node src/cli.mjs` dali em uma missão nova de laboratório local autorizado. O formato da sessão e os contratos da versão corrente evoluíram desde essa base. Mantenha as sessões separadas.

## Mapa por produto

A [avaliação EXP-0001](../experiments/EXP-0001.md) fixa a referência de cobertura por missão antes da projeção de produto.

[Referência dos ensaios de cenários](cenarios.md)

## Automação em 15/12/2026

A [experiência EXP-0002](../experiments/EXP-0002.md) usa o conteúdo de
`skills/qa-automatizar/SKILL.md` na base `82c1fe6a3e9d52d653a9c9521ff933dccf12cc09`.
Os braços de desenvolvimento foram preservados no laboratório externo.
SHA-256 em bytes dos textos fornecidos a GPT-6.2 Sol high:

| Braço | SHA-256 |
| --- | --- |
| Referência | `e6f761a0b05e40bcf2dd4526303f3b547adc9259ff69cf33965d2f384c0776b6` |
| Candidata 01 | `7208bda7321a386e5490219890d627502e43e7079c90a2fe7e836386a6516913` |
| Candidata 02 | `3832c6538859c861c0f9c53555cdc46649c2328c6686b0625b2423dcdce5941a` |
| Candidata 03 | `7f6ddfa8f2fcdadcd6dac9fd4f9f559aaa5960cd2e460dcd257b55ad3c8fe860` |
| Revisão após a campanha 03 | `b1d44c75676a863224f38d8ca0c73efb7c6473aa4e04d6dc95754bff5f5b701f` |
| Conferência prévia · 03 | `c6804c92952ed744d068f9e795fe54b0e63bf923df4887a170b5b392bcc1440b` |
| Candidata 04 · aceite e controle | `da10bcf670c0c1f85d4db625cc22a7176cc7005d12dbd019a240423def45a5f0` |
| Candidata 05 · retomada com parecer | `1a1e0abb80af49e95b1b0f55fbcf3494331673a8c016dd7b4d5e08914dce3239` |
| Candidata 06 · efeito exigido | `8deec833c43e0955e214638db6cb39cf30feecb901c8a854244ffae2966679ef` |
| Revisão 06 · encaminhamento | `0571f98ac35d0ca4644da4b4bf525260da5634c7b03488f61c263c58d457d21f` |
| Revisão 06 · condição de aplicação | `99909e83e9052e4f6a0a9753ab341e48a89026e36078e5e5fe6f120490dcbef8` |

Essas assinaturas identificam instruções de triagem. O commit de base não
inclui o código local das ferramentas sob avaliação.

## Automação preventiva · Pilotos de decisão 18 e 19

São versões locais de `qa-automatizar` na worktree de automação, sem
publicação entre os pilotos. O [protocolo de avaliação](../experiments/EXP-0002.md#pilotos-18-e-19--perguntas-e-contas)
identifica arquivos compilados, limites e perdas da coleta.

| Versão nos pilotos | SHA-256 do texto integral |
| --- | --- |
| Referência 17 usada no piloto 18 | `c9ff69899f78ecc7d404ed703efd080ec7ee947b6398b22ae82042f11337509b` |
| Orientação de perguntas 18 e referência de 19 | `a41399c9317cf2b8095f373f066b75e382cf2189ab993ddec9f5dce942807442` |
| Cálculo de todas as contas derivadas 18 | `f7ecccb0da43f6da4d243ac5619c4ac04f18c85ba8bf98a01bc2eeb2c327be50` |
| Cálculo seletivo 19 | `029a300572e4f923c82695c7a9f2bd82b2d691860240c63e773c44c2198947f6` |
| Orientação sobre rascunhos após o piloto 19 | `734ec761287c0c26f873fda25ccd52112f7a13c6d6be260e123826a803ef9cca` |
| Encaminhamento por categoria do piloto 20 | `b0b73030930eb80096ae517bd70e55007c3c88991a7305fd37a112ea371a5b85` |

A [rodada 21](../results/automacao-20261216-21.md) e o piloto 23
usaram o mesmo texto integral escolhido no piloto 20. Na rodada 21,
o laboratório preservou a categoria original durante a retomada.
A variante do [piloto 22](../results/automacao-20261216-23.md),
`d134894e887505c262efdadc89b2dc56171f6108dc2d533928ee45a8675977e1`,
ficou restrita ao laboratório por recomendar automação sem confirmar
a escolha do solicitante.

Referência de planejamento de fronteiras · [7d64414](../results/fronteiras-20261218.md), com a skill qa-planejar inalterada nos três ensaios.

Referência do [Knowledge Core](../results/evolucao-conhecimento.md) · `f9fa0bf`, 12 perguntas sintéticas, 6 de 11 consultas elegíveis completas e uma fonte vencida corretamente omitida.
O [histórico em JSON](knowledge-open-1.json) separa métricas de consulta e de agentes. O valor `null` indica ausência de rodada.

[Conhecimento V5 a V10](../results/evolucao-conhecimento-2.md) · `9a553cc` com continuação, 53 provas completas em 90 perguntas respondíveis, dez lacunas separadas.

[Conhecimento V11 a V18](../results/evolucao-conhecimento-3.md) · V10 em `1370698`, 73 provas completas em 200 perguntas inéditas, mais 40 lacunas. Não comparar diretamente com lotes de outra composição.

[Conhecimento V19 a V26](../results/evolucao-conhecimento-4.md) · V10 em `651139a`, 115 provas completas em 150 perguntas de desenvolvimento, 30 lacunas à parte. Manual com V10 em 16 famílias curtas, 16 decisões com prova e 46.940 tokens.
