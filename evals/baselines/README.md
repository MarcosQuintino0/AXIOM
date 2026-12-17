# Referências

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
