---
name: qa-atualizar
description: Planejar, ensaiar, aplicar e reverter versões do tools/ oficial em um projeto de automação autorizado.
---

# Atualizar ferramentas de automação

**Limites de QA.** Frontend e backend são somente leitura, inclusive por ferramentas e subagentes. Use só o espaço autorizado de QA. Cada operação de Git que publique ou registre alterações exige autorização explícita do usuário para o repositório e a branch. Autorizar commit não autoriza push.

Use esta skill quando a equipe solicitar adoção ou atualização de uma versão
oficial de `tools/`, recuperação de uma promoção interrompida ou reversão.
Para desenvolver o núcleo oficial, use
[qa-desenvolver](../qa-desenvolver/SKILL.md).

1. Identifique a pasta exclusiva de automação autorizada, seu marcador, perfil
   e a versão exata solicitada. Separe os artefatos da atualização em uma área
   de QA autorizada. Durante QA, os fontes do frontend e do backend são
   somente leitura. Isso também vale para ferramentas, testes e subagentes.
2. Execute `qa automation tools preview` com `--project`, `--version` e
   `--plan`. Confira a origem, os hashes e as decisões por arquivo. Informe
   os conflitos e preserve o conjunto se a instalação anterior estiver sem
   referência ou houver edição, exclusão ou colisão. Sugira configuração ou
   extensão local quando fizer sentido. Trate migração como uma mudança
   revisada.
3. Use `qa automation tools rehearse` com o plano e `--copy`. Revise as
   verificações embutidas. Na cópia, execute os controles locais exigidos
   em `requiredChecks` e de runner em `runnerRequired` com dados sintéticos
   e laboratório autorizado. Preserve a saída TAP no caminho `evidence` e
   registre o comprovante no caminho `approval`. Siga o formato e a
   vinculação à cópia no guia. Em suíte adotada, explicite o motivo para
   runner pendente e comprove os controles locais. Um pedido de prévia
   termina com o plano e as evidências disponíveis.
4. Com autorização para aplicar a versão revisada, execute
   `qa automation tools apply` com o mesmo plano, cópia e comprovante.
   Se o estado mudou ou a cópia tem comprovante anterior ao formato atual,
   faça um novo ensaio. Em caso de operação interrompida use
   `qa automation tools recover`. Use `qa automation tools rollback`
   quando a equipe solicitar reversão. Se houver edição posterior em um
   caminho afetado, preserve-a e registre o conflito.
5. Informe a versão final, os controles exercitados, a verificação das
   personalizações e a situação do runner. Um runner pendente mantém a
   conclusão limitada à compatibilidade local e à preservação dos arquivos.
   Commit e push exigem autorização própria para o repositório e a branch.

**Fronteiras da atualização.** Leia o marcador `.qa-automation-project.json`, o manifesto da versão instalada e os arquivos da suíte. Grave o plano, a cópia, a evidência e o comprovante na área de QA da atualização. Confira no plano as alterações de `tools/`. O atualizador mantém também o diário e a trava locais. Specs, configuração local, rastros e o perfil da suíte ficam com a equipe. Trocar o executor exige um novo projeto pela [qa-projeto](../qa-projeto/SKILL.md). A atualização não precisa de acesso ao acervo, aos catálogos ou ao índice privado e não os altera. Tentativas anteriores continuam ligadas à revisão de teste em que rodaram. Sem a referência da versão instalada, preserve os arquivos e entregue o conflito para decisão.

Consulte os exemplos e limites no [guia de atualização](../../docs/automacao-atualizar.md).
