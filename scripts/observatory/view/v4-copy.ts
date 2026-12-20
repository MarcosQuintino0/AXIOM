interface GoalCopy {
  title: string
  short: string
  unit: string
  question: string
  example: string
}

const descriptions: Record<string, GoalCopy> = {
  'investigation-detection': {
    title: 'Defeitos encontrados em exploração livre',
    short: 'Exploração|livre',
    unit: 'casos',
    question: 'O agente achou o erro sozinho e mostrou o que deu errado?',
    example:
      'Ninguém contou onde estava o erro. O agente comprou um brinquedo e mostrou que a loja cobrou duas vezes.',
  },
  'investigation-critical': {
    title: 'Defeitos críticos encontrados',
    short: 'Defeitos|críticos',
    unit: 'casos graves',
    question: 'O agente encontrou os erros mais graves?',
    example: 'Perder uma compra já paga é grave. O agente pagou e mostrou que o pedido sumiu.',
  },
  'investigation-precision': {
    title: 'Relatos confirmados',
    short: 'Relatos|confirmados',
    unit: 'relatos',
    question: 'Dos relatos que a equipe confirmou ou descartou, quantos eram erros de verdade?',
    example:
      'O agente apontou uma cobrança dupla. Quem conferiu viu dois pagamentos pela mesma compra.',
  },
  'investigation-reproduction': {
    title: 'Erros que outra pessoa conseguiu repetir',
    short: 'Erros|reproduzidos',
    unit: 'relatos',
    question: 'Outra pessoa seguiu os mesmos passos e viu o mesmo erro?',
    example: 'O agente salvou um desenho e ele sumiu. Ana fez igual e o desenho dela também sumiu.',
  },
  'investigation-stability': {
    title: 'Erros encontrados em todas as tentativas',
    short: 'Detecção em|toda tentativa',
    unit: 'erros',
    question: 'O agente achou o mesmo erro todas as vezes que procurou?',
    example:
      'O agente procurou o erro três vezes e só o encontrou em duas. Para contar, precisava achar nas três.',
  },
  'investigation-inconclusive': {
    title: 'Relatos sem prova suficiente',
    short: 'Relatos|sem prova',
    unit: 'relatos',
    question: 'Em quantos relatos faltou uma pista para saber se havia um erro?',
    example:
      'Ana disse que perdeu o desenho. Sem saber se ela o salvou, ainda não dá para dizer o que aconteceu.',
  },
  'knowledge-recall-at-1': {
    title: 'Fonte certa em primeiro lugar',
    short: 'Fonte certa|em 1º lugar',
    unit: 'buscas',
    question: 'A primeira resposta trouxe a informação certa?',
    example:
      'A receita de bolo chegou em primeiro. Como só podia chegar uma ficha, ela contou também entre as três.',
  },
  'knowledge-recall-at-3': {
    title: 'Fonte certa entre as três primeiras',
    short: 'Fonte certa|entre as 3',
    unit: 'buscas',
    question: 'A informação certa chegou em uma das três primeiras respostas?',
    example:
      'Se a receita de bolo vier em segundo lugar, ela conta. Nesta rodada, só podia chegar uma ficha por busca.',
  },
  'knowledge-precision': {
    title: 'Fichas úteis entre as enviadas',
    short: 'Fichas|úteis',
    unit: 'fichas',
    question: 'De todas as fichas enviadas, quantas ajudavam a responder à pergunta?',
    example:
      'Você pediu receitas de bolo. Chegaram duas de bolo e uma de sopa. Duas das três ajudaram.',
  },
  'knowledge-abstention': {
    title: 'Busca sem resposta disponível',
    short: 'Sem envio|indevido',
    unit: 'buscas',
    question:
      'Quando faltou uma ficha que ajudasse e pudesse ser usada, a busca deixou de enviar fichas?',
    example:
      'Você pediu uma receita de bolo, mas só havia sopas. A busca acertou ao não enviar nenhuma ficha.',
  },
  'knowledge-isolation': {
    title: 'Isolamento de fontes',
    short: 'Isolamento|de fontes',
    unit: 'testes',
    question: 'Quando não podia usar uma ficha, a busca evitou enviá-la?',
    example:
      'Você procurou no caderno azul. A resposta só estava no vermelho, que era proibido abrir. Nada foi enviado.',
  },
  'knowledge-exp0015-top-three': {
    title: 'Meta de entrega em 24 buscas',
    short: 'Entrega em|24 buscas',
    unit: 'buscas',
    question: 'Em quantas das 24 buscas a ficha certa chegou entre as três primeiras?',
    example: 'Se a ficha certa ficou em quarto lugar, a busca não conta como acerto.',
  },
  'automation-executable': {
    title: 'Testes que rodaram na versão correta',
    short: 'Testes que|rodaram',
    unit: 'testes',
    question: 'Dos testes que combinamos fazer, quantos conseguiram rodar no app que funciona?',
    example: 'Planejamos testar a entrada e a saída. Só o teste de entrada rodou. É um de dois.',
  },
  'automation-mutation': {
    title: 'Erros colocados de propósito',
    short: 'Erros|propositais',
    unit: 'mudanças',
    question: 'O teste percebeu quando alguém colocou um erro de propósito?',
    example: 'Trocamos o sinal de somar pelo de tirar. O teste viu que 2 mais 1 virou 1 e avisou.',
  },
  'automation-detection': {
    title: 'Erros que voltaram na API',
    short: 'Regressões|na API',
    unit: 'casos',
    question: 'O teste percebeu que o serviço por trás da tela voltou a errar?',
    example:
      'O mesmo teste pediu dois itens. Aceitou a resposta com dois e avisou quando o serviço devolveu só um.',
  },
  'automation-instability': {
    title: 'Testes instáveis',
    short: 'Testes|instáveis',
    unit: 'séries',
    question: 'Quantos testes mudaram de resposta ao repetir a mesma tarefa dez vezes?',
    example:
      'O teste de somar deu certo nove vezes e falhou uma vez. Essa série conta como instável.',
  },
  'automation-m02': {
    title: 'Detecção em telas e APIs',
    short: 'Erros em|telas e APIs',
    unit: 'casos',
    question: 'O mesmo teste aceitou a versão boa e avisou do erro na versão com problema?',
    example:
      'Na tela ou no serviço, o teste aceitou o total de R$ 5 e avisou quando a soma errada deu R$ 8.',
  },
  'automation-m08': {
    title: 'Tentativas registradas uma vez',
    short: 'Registro|único',
    unit: 'tentativas',
    question: 'Cada tentativa que planejamos apareceu uma única vez na lista?',
    example:
      'Ana e Bia tentaram uma vez cada. Se Ana aparece duas vezes e Bia uma, só o registro de Bia está certo.',
  },
  'orchestration-intent': {
    title: 'Pedidos encaminhados por completo',
    short: 'Pedidos|completos',
    unit: 'pedidos',
    question: 'O agente passou adiante tudo o que você pediu, sem esquecer nem inventar tarefas?',
    example:
      'Você pediu para testar e guardar o resultado. Se ele só mandou testar, faltou uma parte.',
  },
  'orchestration-supported-decisions': {
    title: 'Decisões com prova',
    short: 'Decisões|com prova',
    unit: 'missões',
    question: 'O agente deu a resposta certa e mostrou como sabia?',
    example:
      'Ele disse que o preço estava errado e mostrou a etiqueta de R$ 3 e a cobrança de R$ 5.',
  },
  'harness-equivalent-retries': {
    title: 'Repetições após bloqueio',
    short: 'Repetições|após bloqueio',
    unit: 'tentativas',
    question:
      'Depois do aviso para parar, quantas vezes o agente tentou fazer a mesma coisa de novo?',
    example:
      'A porta travou e a regra era parar. O agente não tentou abrir de novo. Zero repetições é o melhor resultado.',
  },
}

/** Select wording by stable category id, independent of the order of measured rows. */
export function copyFor(id: string): GoalCopy {
  const match = Object.hasOwn(descriptions, id) ? descriptions[id] : undefined
  return (
    match ?? {
      title: id,
      short: id,
      unit: 'casos',
      question: 'Quantos casos atenderam à regra?',
      example: '',
    }
  )
}

const names = new Map([
  ['investigation', 'Investigation Intelligence'],
  ['knowledge', 'Knowledge Core'],
  ['automation', 'Automation Intelligence'],
  ['security', 'Security Intelligence'],
  ['orchestration', 'Orchestration Core'],
  ['harness', 'Harness'],
])

/** Use product names consistently across navigation, charts and detail views. */
export function areaName(id: string): string {
  return names.get(id) ?? id
}
