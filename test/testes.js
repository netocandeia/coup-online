// Testes das regras do Coup. Rode com:  npm test
const assert = require('assert');
const { Game } = require('../game');

const PERSONAGENS = ['duque', 'assassino', 'condessa', 'capitao', 'embaixador', 'inquisidor'];

let passaram = 0;
let falharam = 0;
function teste(nome, fn) {
  try {
    fn();
    passaram++;
    console.log('✅ ' + nome);
  } catch (e) {
    falharam++;
    console.log('❌ ' + nome + '\n     ' + e.message);
  }
}

// ---------- auxiliares ----------
function jogoBase(n = 3, dupla = false) {
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'J' + i })));
  g.duplaContestacao = dupla; // false = regra clássica; true = contestação em duas rodadas
  g.turn = 0;
  return g;
}
function setCartas(g, i, c1, c2) {
  g.players[i].cards[0].char = c1;
  g.players[i].cards[1].char = c2;
}
function ocultas(p) {
  return p.cards.filter((c) => !c.revealed).length;
}
function reveladas(p) {
  return p.cards.filter((c) => c.revealed).length;
}
// todos os que faltam respondem "deixar passar" até a ação ser resolvida
function todosPassam(g) {
  let guarda = 0;
  while (g.phase === 'react' && guarda++ < 50) {
    const espera = g.esperando();
    if (!espera) break;
    g.pass(espera.ids[0]);
  }
}

// =====================================================
// TESTES DE REGRAS
// =====================================================
console.log('\n=== Testes de regras ===\n');

teste('Renda soma 1 moeda e passa a vez', () => {
  const g = jogoBase();
  assert.strictEqual(g.action('p0', { type: 'renda' }), null);
  assert.strictEqual(g.players[0].coins, 3);
  assert.strictEqual(g.cur().id, 'p1');
});

teste('Limite de 10 moedas: Taxas com 8 moedas termina em 10', () => {
  const g = jogoBase();
  g.players[0].coins = 8;
  g.action('p0', { type: 'taxas' });
  todosPassam(g);
  assert.strictEqual(g.players[0].coins, 10);
});

teste('Limite de 10 moedas: Extorquir com 9 moedas termina em 10', () => {
  const g = jogoBase();
  g.players[0].coins = 9;
  g.players[1].coins = 5;
  g.action('p0', { type: 'extorquir', target: 'p1' });
  todosPassam(g);
  assert.strictEqual(g.players[0].coins, 10);
  assert.strictEqual(g.players[1].coins, 3);
});

teste('Com 10 moedas só o Golpe de Estado é aceito', () => {
  const g = jogoBase();
  g.players[0].coins = 10;
  assert.strictEqual(typeof g.action('p0', { type: 'renda' }), 'string');
});

teste('Golpe certo tira só 1 carta, mesmo com 2 iguais', () => {
  const g = jogoBase();
  g.players[0].coins = 7;
  setCartas(g, 1, 'capitao', 'capitao');
  assert.strictEqual(g.action('p0', { type: 'golpe', target: 'p1', guess: 'capitao' }), null);
  assert.strictEqual(reveladas(g.players[1]), 1);
  assert.strictEqual(ocultas(g.players[1]), 1);
  assert.strictEqual(g.players[0].coins, 0);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(g.cur().id, 'p1');
});

teste('Golpe errado gasta as moedas e o alvo troca uma carta', () => {
  const g = jogoBase();
  g.players[0].coins = 7;
  setCartas(g, 1, 'duque', 'condessa');
  const baralho = g.deck.length;
  g.action('p0', { type: 'golpe', target: 'p1', guess: 'capitao' });
  assert.strictEqual(g.players[0].coins, 0);
  assert.strictEqual(g.phase, 'swap');
  assert.strictEqual(g.chooseSwap('p1', 0), null);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(ocultas(g.players[1]), 2);
  assert.strictEqual(reveladas(g.players[1]), 0);
  assert.strictEqual(g.deck.length, baralho);
});

teste('Golpe errado com o alvo com 1 carta: troca automática', () => {
  const g = jogoBase();
  g.players[0].coins = 7;
  g.players[1].cards[1].revealed = true;
  g.players[1].cards[0].char = 'duque';
  g.action('p0', { type: 'golpe', target: 'p1', guess: 'condessa' });
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(ocultas(g.players[1]), 1);
});

teste('Golpe com personagem inválido é recusado e não gasta moedas', () => {
  const g = jogoBase();
  g.players[0].coins = 7;
  assert.strictEqual(typeof g.action('p0', { type: 'golpe', target: 'p1', guess: 'xyz' }), 'string');
  assert.strictEqual(g.players[0].coins, 7);
});

teste('Contestação: o blefe é descoberto e a ação falha', () => {
  const g = jogoBase();
  setCartas(g, 0, 'condessa', 'assassino');
  g.action('p0', { type: 'taxas' });
  assert.strictEqual(g.challenge('p1'), null);
  assert.strictEqual(g.phase, 'lose');
  assert.strictEqual(g.loseInfo.player, 'p0');
  g.chooseLose('p0', 0);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(ocultas(g.players[0]), 1);
  assert.strictEqual(g.players[0].coins, 2);
});

teste('Contestação errada: quem contestou perde e a ação continua', () => {
  const g = jogoBase();
  setCartas(g, 0, 'duque', 'condessa');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  assert.strictEqual(g.phase, 'lose');
  g.chooseLose('p1', 0);
  assert.strictEqual(ocultas(g.players[1]), 1);
  assert.strictEqual(ocultas(g.players[0]), 2);
  assert.strictEqual(g.players[0].coins, 5);
  assert.strictEqual(g.phase, 'turn');
});

teste('Inquisidor NÃO bloqueia Extorsão; Capitão bloqueia', () => {
  const g = jogoBase();
  g.action('p0', { type: 'extorquir', target: 'p1' });
  g.pass('p1');
  g.pass('p2');
  assert.strictEqual(typeof g.block('p2', 'capitao'), 'string'); // só o alvo bloqueia
  assert.strictEqual(typeof g.block('p1', 'inquisidor'), 'string');
  assert.strictEqual(g.block('p1', 'capitao'), null);
});

teste('Condessa bloqueia o Assassino', () => {
  const g = jogoBase();
  g.players[0].coins = 3;
  g.action('p0', { type: 'assassinar', target: 'p1' });
  g.pass('p1');
  g.pass('p2');
  assert.strictEqual(g.block('p1', 'condessa'), null);
  g.pass('p0');
  g.pass('p2');
  assert.strictEqual(ocultas(g.players[1]), 2);
  assert.strictEqual(g.players[0].coins, 0);
  assert.strictEqual(g.phase, 'turn');
});

teste('Inquisidor: comprar 1 carta mantém o número de cartas', () => {
  const g = jogoBase();
  setCartas(g, 0, 'inquisidor', 'duque');
  const baralho = g.deck.length;
  g.action('p0', { type: 'trocar_inq' });
  todosPassam(g);
  assert.strictEqual(g.phase, 'exchange');
  assert.strictEqual(g.pending.options.length, 3);
  assert.strictEqual(g.chooseExchange('p0', [0, 1]), null);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(ocultas(g.players[0]), 2);
  assert.strictEqual(g.deck.length, baralho);
});

teste('Inquisidor: examinar, ver a carta e forçar a troca', () => {
  const g = jogoBase();
  setCartas(g, 0, 'inquisidor', 'duque');
  setCartas(g, 1, 'condessa', 'capitao');
  g.action('p0', { type: 'examinar', target: 'p1' });
  todosPassam(g);
  assert.strictEqual(g.phase, 'inspect');
  assert.strictEqual(g.inspectPick('p1', 1), null);
  assert.strictEqual(g.view('p0').inspectChar, 'capitao');
  assert.strictEqual(g.view('p2').inspectChar, null);
  assert.strictEqual(typeof g.inspectDecide('p1', true), 'string');
  assert.strictEqual(g.inspectDecide('p0', true), null);
  assert.strictEqual(g.phase, 'turn');
});

teste('Cronômetro: quem o jogo espera e a jogada automática', () => {
  // vez do jogador
  let g = jogoBase();
  assert.deepStrictEqual(g.esperando().ids, ['p0']);
  g.autoPlay(['p0']);
  assert.strictEqual(g.players[0].coins, 3);
  assert.strictEqual(g.cur().id, 'p1');

  // 10 moedas: Golpe obrigatório
  g = jogoBase();
  g.players[0].coins = 10;
  g.autoPlay(['p0']);
  assert.strictEqual(g.players[0].coins, 3);

  // janela de contestação: todos deixam passar
  g = jogoBase();
  g.action('p0', { type: 'taxas' });
  assert.deepStrictEqual(g.esperando().ids.sort(), ['p1', 'p2']);
  g.autoPlay(g.esperando().ids);
  assert.strictEqual(g.players[0].coins, 5);
  assert.strictEqual(g.phase, 'turn');

  // perder influência: sorteia uma carta
  g = jogoBase();
  setCartas(g, 0, 'condessa', 'assassino');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.autoPlay(['p0']);
  assert.strictEqual(ocultas(g.players[0]), 1);
  assert.strictEqual(g.phase, 'turn');

  // troca de cartas: mantém as mesmas
  g = jogoBase();
  setCartas(g, 0, 'inquisidor', 'duque');
  g.action('p0', { type: 'trocar_inq' });
  todosPassam(g);
  g.autoPlay(['p0']);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(g.players[0].cards[0].char, 'inquisidor');
  assert.strictEqual(g.players[0].cards[1].char, 'duque');
});

teste('Desconexão: quem agia sai e a mesa continua', () => {
  const g = jogoBase();
  g.action('p0', { type: 'taxas' });
  g.forfeit('p0');
  assert.strictEqual(g.phase, 'turn');
  assert.ok(g.cur().alive);
  assert.notStrictEqual(g.cur().id, 'p0');
});

teste('Desconexão: quem agia sai enquanto outro escolhe a carta a perder', () => {
  const g = jogoBase();
  setCartas(g, 0, 'duque', 'condessa');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1'); // p1 vai perder uma carta
  g.forfeit('p0'); // p0 sai nesse meio tempo
  assert.strictEqual(g.phase, 'lose');
  g.chooseLose('p1', 0);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(g.players[0].coins, 0); // a ação dele foi cancelada
  assert.ok(g.cur().alive);
});

teste('Desconexão no meio da troca devolve as cartas ao baralho', () => {
  const g = jogoBase();
  setCartas(g, 0, 'embaixador', 'duque');
  const baralho = g.deck.length;
  g.action('p0', { type: 'trocar' });
  todosPassam(g);
  assert.strictEqual(g.phase, 'exchange');
  g.forfeit('p0');
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(g.deck.length, baralho);
});

teste('Fim da partida no meio da troca devolve as cartas ao baralho', () => {
  const g = jogoBase(2);
  setCartas(g, 0, 'inquisidor', 'duque');
  const baralho = g.deck.length;
  g.action('p0', { type: 'trocar_inq' });
  todosPassam(g);
  assert.strictEqual(g.phase, 'exchange');
  g.forfeit('p1'); // o outro jogador sai e a partida acaba
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.deck.length, baralho);
});

teste('Com 2 jogadores, quem sai dá a vitória ao outro', () => {
  const g = jogoBase(2);
  g.forfeit('p1');
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.winner, 'J0');
});

teste('Golpe que elimina o último oponente encerra a partida', () => {
  const g = jogoBase(2);
  g.players[0].coins = 7;
  g.players[1].cards[1].revealed = true;
  g.players[1].cards[0].char = 'duque';
  g.action('p0', { type: 'golpe', target: 'p1', guess: 'duque' });
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.winner, 'J0');
  assert.strictEqual(g.view('p0').resumo.ranking[0].id, 'p0');
});

teste('Eventos: blefe descoberto e carta perdida chegam para a tela', () => {
  const g = jogoBase();
  setCartas(g, 0, 'condessa', 'assassino');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  assert.ok(g.eventos.some((e) => e.tipo === 'blefe' && e.char === 'duque' && e.id === 'p0'));
  g.chooseLose('p0', 0);
  assert.ok(g.eventos.some((e) => e.tipo === 'perde' && e.id === 'p0'));
  assert.strictEqual(g.view('p2').eventoSeq, g.eventoSeq);
});

teste('Quem já respondeu aparece na visão da janela de contestação', () => {
  const g = jogoBase();
  g.action('p0', { type: 'taxas' });
  g.pass('p1');
  const v = g.view('p2');
  assert.deepStrictEqual(v.reacao.passed, ['p1']);
  assert.ok(v.reacao.responders.includes('p2'));
});

teste('Dupla contestação: quem foi contestado desiste e ninguém perde influência', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'condessa', 'assassino'); // não tem o Duque
  g.action('p0', { type: 'taxas' });
  assert.strictEqual(g.challenge('p1'), null);
  assert.strictEqual(g.pending.stage, 'defend');
  assert.deepStrictEqual(g.esperando().ids, ['p0']);
  assert.strictEqual(typeof g.pass('p0'), 'string'); // "deixar passar" não vale aqui
  assert.strictEqual(typeof g.insistir('p1'), 'string'); // só o contestado decide
  assert.strictEqual(g.desistir('p0'), null);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(g.cur().id, 'p1');
  assert.strictEqual(ocultas(g.players[0]), 2);
  assert.strictEqual(ocultas(g.players[1]), 2);
  assert.strictEqual(g.players[0].coins, 2); // Taxas não rendeu
});

teste('Dupla contestação: insistir abre a 2ª rodada e, sem nova contestação, a ação continua', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'condessa', 'assassino');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  assert.strictEqual(g.insistir('p0'), null);
  assert.strictEqual(g.pending.stage, 'challenge');
  assert.strictEqual(g.pending.rodada, 2);
  assert.deepStrictEqual(g.esperando().ids.sort(), ['p1', 'p2']); // todos, inclusive quem contestou antes
  g.pass('p1');
  g.pass('p2');
  assert.strictEqual(g.players[0].coins, 5); // o blefe passou e Taxas rendeu
  assert.strictEqual(ocultas(g.players[0]), 2);
  assert.strictEqual(g.phase, 'turn');
});

teste('Dupla contestação: contestar de novo verifica a carta (blefe)', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'condessa', 'assassino');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.insistir('p0');
  assert.strictEqual(g.challenge('p2'), null); // na 2ª rodada pode contestar qualquer um
  assert.strictEqual(g.phase, 'lose');
  assert.strictEqual(g.loseInfo.player, 'p0');
  g.chooseLose('p0', 0);
  assert.strictEqual(ocultas(g.players[0]), 1);
  assert.strictEqual(g.players[0].coins, 2);
  assert.strictEqual(g.phase, 'turn');
});

teste('Dupla contestação: contestar de novo com a carta certa faz o contestador perder', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'duque', 'condessa');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.insistir('p0');
  g.challenge('p1');
  assert.strictEqual(g.phase, 'lose');
  assert.strictEqual(g.loseInfo.player, 'p1');
  g.chooseLose('p1', 0);
  assert.strictEqual(g.players[0].coins, 5);
  assert.strictEqual(g.phase, 'turn');
});

teste('Dupla contestação vale também para o bloqueio: desistir do bloqueio deixa a ação passar', () => {
  const g = jogoBase(3, true);
  g.players[0].coins = 3;
  g.action('p0', { type: 'assassinar', target: 'p1' });
  g.pass('p1');
  g.pass('p2'); // ninguém contesta o Assassino
  assert.strictEqual(g.block('p1', 'condessa'), null);
  assert.strictEqual(g.challenge('p0'), null); // p0 contesta o bloqueio
  assert.strictEqual(g.pending.stage, 'defend');
  assert.deepStrictEqual(g.esperando().ids, ['p1']);
  assert.strictEqual(g.desistir('p1'), null); // p1 desiste do bloqueio: o assassinato acontece
  assert.strictEqual(g.phase, 'lose');
  assert.strictEqual(g.loseInfo.player, 'p1');
  g.chooseLose('p1', 0);
  assert.strictEqual(ocultas(g.players[1]), 1);
  assert.strictEqual(g.phase, 'turn');
});

teste('Cronômetro: quem foi contestado e não responde insiste automaticamente', () => {
  const g = jogoBase(3, true);
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.autoPlay(['p0']);
  assert.strictEqual(g.pending.stage, 'challenge');
  assert.strictEqual(g.pending.rodada, 2);
});

teste('Desconexão: quem foi contestado sai durante a decisão', () => {
  const g = jogoBase(3, true);
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.forfeit('p0');
  assert.strictEqual(g.phase, 'turn');
  assert.ok(g.cur().alive);
});

teste('Desconexão: quem contestou sai durante a decisão do outro', () => {
  const g = jogoBase(3, true);
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.forfeit('p1');
  assert.strictEqual(g.pending.stage, 'defend');
  assert.strictEqual(g.insistir('p0'), null);
  g.pass('p2');
  assert.strictEqual(g.phase, 'turn');
});

teste('Eventos: ação com alvo e contestação chegam para a tela', () => {
  const g = jogoBase(3, true);
  g.players[0].coins = 3;
  g.action('p0', { type: 'assassinar', target: 'p1' });
  assert.ok(g.eventos.some((e) => e.tipo === 'acao' && e.acao === 'assassinar' && e.de === 'p0' && e.para === 'p1'));
  g.challenge('p2');
  assert.ok(g.eventos.some((e) => e.tipo === 'contesta' && e.de === 'p2' && e.para === 'p0'));
});

teste('Dupla contestação: quem foi contestado desiste e ninguém perde influência', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'condessa', 'assassino'); // não tem o Duque
  g.action('p0', { type: 'taxas' });
  assert.strictEqual(g.challenge('p1'), null);
  assert.strictEqual(g.pending.stage, 'defend');
  assert.deepStrictEqual(g.esperando().ids, ['p0']);
  assert.strictEqual(typeof g.pass('p0'), 'string'); // "deixar passar" não vale aqui
  assert.strictEqual(typeof g.insistir('p1'), 'string'); // só o contestado decide
  assert.strictEqual(g.desistir('p0'), null);
  assert.strictEqual(g.phase, 'turn');
  assert.strictEqual(g.cur().id, 'p1');
  assert.strictEqual(ocultas(g.players[0]), 2);
  assert.strictEqual(ocultas(g.players[1]), 2);
  assert.strictEqual(g.players[0].coins, 2); // Taxas não rendeu
});

teste('Dupla contestação: insistir abre a 2ª rodada e, sem nova contestação, a ação continua', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'condessa', 'assassino');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  assert.strictEqual(g.insistir('p0'), null);
  assert.strictEqual(g.pending.stage, 'challenge');
  assert.strictEqual(g.pending.rodada, 2);
  assert.deepStrictEqual(g.esperando().ids.sort(), ['p1', 'p2']); // todos, inclusive quem contestou antes
  g.pass('p1');
  g.pass('p2');
  assert.strictEqual(g.players[0].coins, 5); // o blefe passou e Taxas rendeu
  assert.strictEqual(ocultas(g.players[0]), 2);
  assert.strictEqual(g.phase, 'turn');
});

teste('Dupla contestação: contestar de novo verifica a carta (blefe)', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'condessa', 'assassino');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.insistir('p0');
  assert.strictEqual(g.challenge('p2'), null); // na 2ª rodada pode contestar qualquer um
  assert.strictEqual(g.phase, 'lose');
  assert.strictEqual(g.loseInfo.player, 'p0');
  g.chooseLose('p0', 0);
  assert.strictEqual(ocultas(g.players[0]), 1);
  assert.strictEqual(g.players[0].coins, 2);
  assert.strictEqual(g.phase, 'turn');
});

teste('Dupla contestação: contestar de novo com a carta certa faz o contestador perder', () => {
  const g = jogoBase(3, true);
  setCartas(g, 0, 'duque', 'condessa');
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.insistir('p0');
  g.challenge('p1');
  assert.strictEqual(g.phase, 'lose');
  assert.strictEqual(g.loseInfo.player, 'p1');
  g.chooseLose('p1', 0);
  assert.strictEqual(g.players[0].coins, 5);
  assert.strictEqual(g.phase, 'turn');
});

teste('Dupla contestação vale também para o bloqueio: desistir do bloqueio deixa a ação passar', () => {
  const g = jogoBase(3, true);
  g.players[0].coins = 3;
  g.action('p0', { type: 'assassinar', target: 'p1' });
  g.pass('p1');
  g.pass('p2'); // ninguém contesta o Assassino
  assert.strictEqual(g.block('p1', 'condessa'), null);
  assert.strictEqual(g.challenge('p0'), null); // p0 contesta o bloqueio
  assert.strictEqual(g.pending.stage, 'defend');
  assert.deepStrictEqual(g.esperando().ids, ['p1']);
  assert.strictEqual(g.desistir('p1'), null); // p1 desiste do bloqueio: o assassinato acontece
  assert.strictEqual(g.phase, 'lose');
  assert.strictEqual(g.loseInfo.player, 'p1');
  g.chooseLose('p1', 0);
  assert.strictEqual(ocultas(g.players[1]), 1);
  assert.strictEqual(g.phase, 'turn');
});

teste('Cronômetro: quem foi contestado e não responde insiste automaticamente', () => {
  const g = jogoBase(3, true);
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.autoPlay(['p0']);
  assert.strictEqual(g.pending.stage, 'challenge');
  assert.strictEqual(g.pending.rodada, 2);
});

teste('Desconexão: quem foi contestado sai durante a decisão', () => {
  const g = jogoBase(3, true);
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.forfeit('p0');
  assert.strictEqual(g.phase, 'turn');
  assert.ok(g.cur().alive);
});

teste('Desconexão: quem contestou sai durante a decisão do outro', () => {
  const g = jogoBase(3, true);
  g.action('p0', { type: 'taxas' });
  g.challenge('p1');
  g.forfeit('p1');
  assert.strictEqual(g.pending.stage, 'defend');
  assert.strictEqual(g.insistir('p0'), null);
  g.pass('p2');
  assert.strictEqual(g.phase, 'turn');
});

teste('Eventos: ação com alvo e contestação chegam para a tela', () => {
  const g = jogoBase(3, true);
  g.players[0].coins = 3;
  g.action('p0', { type: 'assassinar', target: 'p1' });
  assert.ok(g.eventos.some((e) => e.tipo === 'acao' && e.acao === 'assassinar' && e.de === 'p0' && e.para === 'p1'));
  g.challenge('p2');
  assert.ok(g.eventos.some((e) => e.tipo === 'contesta' && e.de === 'p2' && e.para === 'p0'));
});

// =====================================================
// SIMULAÇÃO DE PARTIDAS INTEIRAS
// =====================================================
console.log('\n=== Simulação de partidas aleatórias ===\n');

const PARTIDAS = 500;
const LIMITE_PASSOS = 20000;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const escolhe = (arr) => arr[Math.floor(Math.random() * arr.length)];

function copiasPara(n) {
  return n <= 6 ? 3 : n <= 8 ? 4 : 5;
}

// regras que nunca podem ser quebradas
function verificar(g, totalCartas) {
  const falhas = [];
  let cartas = g.deck.length;
  for (const p of g.players) {
    cartas += p.cards.length;
    const o = ocultas(p);
    if (p.coins < 0 || p.coins > 10) falhas.push(`${p.name} com ${p.coins} moedas`);
    if (p.alive && o === 0) falhas.push(`${p.name} está vivo sem cartas ocultas`);
    if (!p.alive && (o !== 0 || p.coins !== 0))
      falhas.push(`${p.name} eliminado, mas com ${o} carta(s) oculta(s) e ${p.coins} moeda(s)`);
  }
  if (g.phase === 'exchange' && g.pending && g.pending.drawn) cartas += g.pending.drawn.length;
  if (cartas !== totalCartas) falhas.push(`total de cartas ${cartas}, esperado ${totalCartas}`);

  const vivos = g.players.filter((p) => p.alive).length;
  if (g.phase === 'over' && vivos !== 1) falhas.push(`partida acabou com ${vivos} vivos`);
  if (g.phase !== 'over' && vivos < 2) falhas.push('menos de 2 vivos, mas a partida não acabou');

  for (const viewer of g.players) {
    const v = g.view(viewer.id);
    for (const q of v.players) {
      if (q.id === viewer.id) continue;
      q.cards.forEach((c) => {
        if (!c.revealed && c.char !== null) falhas.push(`${viewer.name} consegue ver carta oculta de ${q.name}`);
      });
    }
    const ehAtor = g.pending && g.pending.actor === viewer.id;
    if (v.inspectChar && !ehAtor) falhas.push(`${viewer.name} vê a carta examinada sem ser o Inquisidor`);
    if (v.options && !ehAtor) falhas.push(`${viewer.name} vê as opções de troca de outro jogador`);
  }
  return falhas;
}

// uma jogada aleatória válida para o jogador
function jogadaAleatoria(g, id, estat) {
  const v = g.view(id);
  const eu = v.players.find((p) => p.id === id);
  const outros = v.players.filter((p) => p.alive && p.id !== id);
  const minhasOcultas = eu.cards.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0);

  switch (g.phase) {
    case 'turn': {
      const tipos = ['renda', 'ajuda_externa', 'golpe', 'taxas', 'assassinar', 'extorquir', 'trocar', 'trocar_inq', 'examinar'];
      const tipo = eu.coins >= 10 ? 'golpe' : escolhe(tipos);
      const alvo = escolhe(outros);
      const erro = g.action(id, { type: tipo, target: alvo.id, guess: escolhe(PERSONAGENS) });
      if (!erro) {
        estat[tipo] = (estat[tipo] || 0) + 1;
        return null;
      }
      // ação escolhida não era possível (por exemplo, poucas moedas): joga uma que seja
      if (eu.coins >= 10) return g.action(id, { type: 'golpe', target: alvo.id, guess: escolhe(PERSONAGENS) });
      return g.action(id, { type: 'renda' });
    }
    case 'react': {
      const r = v.myReact;
      if (!r) return 'o jogo espera por ' + id + ', mas ele não pode responder';
      if (r.defender) {
        const insiste = Math.random() < 0.6;
        const chave = insiste ? 'insistencias' : 'desistencias';
        estat[chave] = (estat[chave] || 0) + 1;
        return insiste ? g.insistir(id) : g.desistir(id);
      }
      const op = ['passar', 'passar'];
      if (r.canChallenge) op.push('contestar');
      if (r.blockChars.length) op.push('bloquear');
      const e = escolhe(op);
      if (e === 'contestar') {
        estat.contestacoes = (estat.contestacoes || 0) + 1;
        return g.challenge(id);
      }
      if (e === 'bloquear') {
        estat.bloqueios = (estat.bloqueios || 0) + 1;
        return g.block(id, escolhe(r.blockChars));
      }
      return g.pass(id);
    }
    case 'lose':
      return g.chooseLose(id, escolhe(minhasOcultas));
    case 'swap':
      return g.chooseSwap(id, escolhe(minhasOcultas));
    case 'exchange': {
      const idxs = [...Array(v.options.length).keys()].sort(() => Math.random() - 0.5).slice(0, minhasOcultas.length);
      return g.chooseExchange(id, idxs);
    }
    case 'inspect':
      if (v.inspect.step === 'pick') return g.inspectPick(id, escolhe(minhasOcultas));
      return g.inspectDecide(id, Math.random() < 0.5);
    default:
      return 'fase inesperada: ' + g.phase;
  }
}

function simularPartida(semente, n, estat) {
  const original = Math.random;
  Math.random = mulberry32(semente);
  try {
    const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'J' + i })));
    const total = copiasPara(n) * PERSONAGENS.length;
    let passos = 0;

    while (g.phase !== 'over') {
      if (++passos > LIMITE_PASSOS) throw new Error(`a partida não terminou em ${LIMITE_PASSOS} passos`);

      const falhas = verificar(g, total);
      if (falhas.length) throw new Error(falhas.join(' | ') + ` (fase ${g.phase}, passo ${passos})`);

      const espera = g.esperando();
      if (!espera) throw new Error(`a mesa travou: ninguém para jogar na fase ${g.phase} (passo ${passos})`);
      const morto = espera.ids.find((id) => !g.byId(id).alive);
      if (morto) throw new Error(`o jogo espera por um jogador eliminado na fase ${g.phase} (passo ${passos})`);

      const sorteio = Math.random();
      if (sorteio < 0.01) {
        // alguém sai da partida no meio de qualquer fase
        estat.desconexoes = (estat.desconexoes || 0) + 1;
        g.forfeit(escolhe(g.players.filter((p) => p.alive)).id);
        continue;
      }
      if (sorteio < 0.03) {
        // o tempo acaba e o jogo joga sozinho
        estat.automaticas = (estat.automaticas || 0) + 1;
        g.autoPlay(espera.ids);
        continue;
      }

      const id = escolhe(espera.ids);
      const erro = jogadaAleatoria(g, id, estat);
      if (erro) throw new Error(`jogada recusada na fase ${g.phase}: "${erro}" (passo ${passos})`);
    }

    const falhas = verificar(g, total);
    if (falhas.length) throw new Error('no fim da partida: ' + falhas.join(' | '));
    return passos;
  } finally {
    Math.random = original;
  }
}

const estat = {};
let simOk = 0;
let simFalhas = 0;
let somaPassos = 0;
let maiorPartida = 0;

for (let i = 0; i < PARTIDAS; i++) {
  const semente = 1000 + i;
  const n = 2 + (i % 9); // de 2 a 10 jogadores
  try {
    const passos = simularPartida(semente, n, estat);
    simOk++;
    somaPassos += passos;
    maiorPartida = Math.max(maiorPartida, passos);
  } catch (e) {
    simFalhas++;
    if (simFalhas <= 5) console.log(`❌ Partida ${i} (semente ${semente}, ${n} jogadores): ${e.message}`);
  }
}
if (simFalhas > 5) console.log(`... e mais ${simFalhas - 5} partida(s) com erro.`);

console.log(`\n${simOk} de ${PARTIDAS} partidas simuladas terminaram sem erro.`);
if (simOk) console.log(`Média de ${Math.round(somaPassos / simOk)} passos por partida (a maior teve ${maiorPartida}).`);
console.log('Situações exercitadas:', JSON.stringify(estat));

// =====================================================
console.log(`\n=== Resumo: ${passaram} testes de regras passaram, ${falharam} falharam; ${simFalhas} simulações com erro ===`);
process.exit(falharam || simFalhas ? 1 : 0);