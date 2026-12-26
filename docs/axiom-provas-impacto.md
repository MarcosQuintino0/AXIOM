# Impacto com fontes no Mercado Demo

A investigação do Mercado Demo pode ler fontes locais autorizadas: a diferença entre dois commits,
o código, o contrato da API e os manuais. O resultado mostra o que a mudança pode afetar e de onde
veio cada informação.

O recurso é opcional. Sem perfil autorizado, a investigação continua como antes.

## Preparar e ligar

1. Crie as fontes em uma pasta própria, nova ou vazia: um repositório Git sem remoto e um perfil
   que diz o que pode ser lido.
2. Abra o painel com `AXIOM_PROOFS=1` e `AXIOM_IMPACT_PROFILE` com o caminho absoluto do perfil.

O caminho do perfil só é aceito na abertura do painel. Nenhuma tela, chamado, endereço ou agente
pode escolher um arquivo.

## O perfil

```json
{
  "schema": 1,
  "product": "mercado-demo",
  "kind": "synthetic-local",
  "title": "Mercado Demo: fontes sintéticas locais",
  "authorization": "Material fictício, preparado pelo operador para a demonstração local.",
  "versions": [
    {
      "version": "4.18.2",
      "repositories": [
        { "name": "Fontes do Mercado Demo", "path": "fontes", "base": "HASH_COMPLETO", "head": "HASH_COMPLETO" }
      ],
      "documents": ["fontes/docs/manual-financeiro.md", "fontes/contratos/api-vendas.yaml"],
      "sources": ["fontes/backend/src/pagamento/estorno.ts"]
    }
  ]
}
```

- Os caminhos são relativos à pasta do perfil e não podem sair dela.
- `base` e `head` são hashes completos, porque um nome de branch pode mudar.
- Cada versão tem as próprias fontes. Uma versão ausente fica sem análise e não usa as de outra.
- Um campo desconhecido, outro produto ou um repositório com remoto faz a leitura ser recusada.

## O que fica guardado

Cada tentativa guarda uma única análise no cofre de provas. Retomar a investigação usa a mesma
análise, mesmo que os arquivos tenham mudado. Se o registro for alterado, ele deixa de ser usado.

| Parte | Significado |
| --- | --- |
| Origem | Commits, arquivos lidos e o resumo criptográfico de cada um |
| Alterações | Arquivos mudados, com linhas adicionadas e removidas |
| Ligação direta | O arquivo usa o que mudou, sem outro arquivo no meio |
| Ligação indireta | O caminho passa por outro arquivo, documento ou teste |
| Riscos | Hipóteses para escolher testes |
| Regras | Linhas das fontes que citam as regras do chamado |
| Lacunas | O que não pôde ser lido ou não confere com o commit |

A nota de prioridade da investigação continua separada e não muda com essa análise.

## O que os agentes recebem

Os agentes recebem nomes de arquivos, rotas e símbolos, contagens, riscos, regras citadas e lacunas.
Não recebem linhas de código nem de documentos. Um nome que poderia conter uma frase fica fora e
entra na contagem de itens omitidos. Os sinais ajudam a levantar hipóteses, e o agente pode
investigar outro caminho.

## Limites

- As fontes são sintéticas e separadas. Elas não são a versão instalada no laboratório, e os commits
  não são os do catálogo.
- As ligações vêm da leitura do texto, sem executar código. Uma ligação ausente não prova que não há
  impacto.
- Os testes encontrados não são executados. A cobertura deles é desconhecida.
- Uma edição feita na pasta depois do commit aparece como lacuna quando atinge um dos trechos
  guardados da mudança. Em outras linhas ou arquivos, ela pode passar sem aviso.
- A leitura aceita até quatro repositórios, 80 fontes e 20 arquivos alterados por repositório.
