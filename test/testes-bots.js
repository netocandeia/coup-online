// Testes dos bots e do tutorial. Rode com:  npm test
const assert = require('assert');
const { Game } = require('../game');
const { decidir } = require('../bot');
const { JOGADAS } = require('../jogadas');
const tutorial = require('../tutorial');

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

// =====================================================
// TUTORIAL
// =====================================================
console.log('\n=== Tutorial guiado ===\n');

teste('O tutorial pode ser concluído seguindo as dicas', () => {
  const g = new Game([
    { id: 'h', name: 'Humano' },
    { id: 'b', name: 'Professor Bot' },
  ]);
  const tut = { passo: 0, humano: 'h', bot: 'b' };
  tutorial.montar(g, 'h', 'b');

  // o bot joga até o jogo esperar pelo humano
  const andar = () => {
    tutorial.avancar(tut, g);
    for (let i = 0; i < 20; i++) {
      const e = g.phase === 'over' ? null : g.esperando();
      if (!e || !e.ids.includes('b')) return;
      const jog = tutorial.decidirBot(tut, g, 'b') || decidir(g.view('b'), 'b', 'esperto');
      const erro = JOGADAS[jog.evento](g, jog.arg, 'b');
      assert.ok(!erro, 'jogada do bot recusada: ' + erro);
      tutorial.avancar(tut, g);
    }
    throw new Error('o bot não parou de jogar');
  };
  const humano = (evento, arg) => {
    assert.ok(tutorial.permitido(tut, g, evento, arg), `"${evento}" deveria ser permitido no passo ${tut.passo}`);
    const erro = JOGADAS[evento](g, arg, 'h');
    assert.ok(!erro, 'jogada recusada: ' + erro);
    andar();
  };

  // passo 0: Renda
  assert.strictEqual(tut.passo, 0);
  assert.ok(!tutorial.permitido(tut, g, 'acao', { type: 'taxas' }));
  humano('acao', { type: 'renda' });

  // passo 1: o bot blefa com Taxas; o humano contesta, o bot insiste e o humano contesta de novo
  assert.strictEqual(tut.passo, 1);
  assert.strictEqual(g.pending.type, 'taxas');
  assert.ok(!tutorial.permitido(tut, g, 'passar'));
  humano('contestar');
  assert.strictEqual(g.pending.stage, 'challenge'); // o professor insistiu
  assert.strictEqual(g.pending.rodada, 2);
  humano('contestar');

  // passo 2: Taxas de verdade
  assert.strictEqual(tut.passo, 2);
  assert.strictEqual(g.cur().id, 'h');
  humano('acao', { type: 'taxas' });

  // passo 3: o bot tenta assassinar, o humano deixa passar e depois bloqueia
  assert.strictEqual(tut.passo, 3);
  assert.strictEqual(g.pending.type, 'assassinar');
  assert.ok(!tutorial.permitido(tut, g, 'contestar'));
  humano('passar');
  assert.strictEqual(g.pending.stage, 'block');
  assert.ok(!tutorial.permitido(tut, g, 'bloquear', 'duque'));
  humano('bloquear', 'condessa');

  // passo 4: Golpe de Estado apostando em Assassino
  assert.strictEqual(tut.passo, 4);
  assert.strictEqual(g.cur().id, 'h');
  assert.ok(!tutorial.permitido(tut, g, 'acao', { type: 'golpe', target: 'b', guess: 'duque' }));
  humano('acao', { type: 'golpe', target: 'b', guess: 'assassino' });

  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.winner, 'Humano');
  assert.strictEqual(tut.passo, 5);
});

teste('O tutorial monta as cartas sem perder nenhuma do baralho', () => {
  for (let i = 0; i < 50; i++) {
    const g = new Game([
      { id: 'h', name: 'Humano' },
      { id: 'b', name: 'Professor Bot' },
    ]);
    tutorial.montar(g, 'h', 'b');
    const todas = [...g.deck];
    g.players.forEach((p) => p.cards.forEach((c) => todas.push(c.char)));
    assert.strictEqual(todas.length, 18);
    PERSONAGENS.forEach((ch) => assert.strictEqual(todas.filter((c) => c === ch).length, 3, ch));
    assert.deepStrictEqual(g.byId('h').cards.map((c) => c.char), ['duque', 'condessa']);
    assert.deepStrictEqual(g.byId('b').cards.map((c) => c.char), ['capitao', 'assassino']);
  }
});

// =====================================================
// BOTS JOGANDO PARTIDAS INTEIRAS
// =====================================================
console.log('\n=== Bots jogando partidas inteiras ===\n');

const PARTIDAS = 300;
const LIMITE_PASSOS = 20000;

function verificar(g, total) {
  const falhas = [];
  let cartas = g.deck.length;
  for (const p of g.players) {
    cartas += p.cards.length;
    const o = p.cards.filter((c) => !c.revealed).length;
    if (p.coins < 0 || p.coins > 10) falhas.push(`${p.name} com ${p.coins} moedas`);
    if (p.alive && o === 0) falhas.push(`${p.name} vivo sem cartas ocultas`);
  }
  if (g.phase === 'exchange' && g.pending && g.pending.drawn) cartas += g.pending.drawn.length;
  if (cartas !== total) falhas.push(`total de cartas ${cartas}, esperado ${total}`);
  return falhas;
}

function simularBots(semente, n, vitorias) {
  const original = Math.random;
  Math.random = mulberry32(semente);
  try {
    const niveis = Array.from({ length: n }, (_, i) => (i % 2 ? 'esperto' : 'facil'));
    const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'B' + i })));
    const copias = n <= 6 ? 3 : n <= 8 ? 4 : 5;
    const total = copias * PERSONAGENS.length;
    let passos = 0;

    while (g.phase !== 'over') {
      if (++passos > LIMITE_PASSOS) throw new Error('a partida não terminou');
      const falhas = verificar(g, total);
      if (falhas.length) throw new Error(falhas.join(' | ') + ` (fase ${g.phase}, passo ${passos})`);

      const espera = g.esperando();
      if (!espera) throw new Error(`a mesa travou na fase ${g.phase} (passo ${passos})`);
      const id = escolhe(espera.ids);
      const nivel = niveis[Number(id.slice(1))];

      const jog = decidir(g.view(id), id, nivel);
      if (!jog) throw new Error(`o bot ${id} não decidiu nada na fase ${g.phase}`);
      const fn = JOGADAS[jog.evento];
      if (!fn) throw new Error('evento desconhecido: ' + jog.evento);
      const erro = fn(g, jog.arg, id);
      if (erro) throw new Error(`o bot ${id} (${nivel}) fez uma jogada recusada (${jog.evento}): ${erro}`);
    }

    const vivo = g.players.find((p) => p.alive);
    const nivelVencedor = niveis[Number(vivo.id.slice(1))];
    vitorias[nivelVencedor] = (vitorias[nivelVencedor] || 0) + 1;
    return passos;
  } finally {
    Math.random = original;
  }
}

const vitorias = {};
let simOk = 0;
let simFalhas = 0;
let somaPassos = 0;
for (let i = 0; i < PARTIDAS; i++) {
  const n = 2 + (i % 9); // de 2 a 10 bots
  try {
    somaPassos += simularBots(5000 + i, n, vitorias);
    simOk++;
  } catch (e) {
    simFalhas++;
    if (simFalhas <= 5) console.log(`❌ Partida ${i} (semente ${5000 + i}, ${n} bots): ${e.message}`);
  }
}
console.log(`${simOk} de ${PARTIDAS} partidas só com bots terminaram sem erro.`);
if (simOk) console.log(`Média de ${Math.round(somaPassos / simOk)} passos por partida.`);
console.log('Vitórias por nível (iniciante contra esperto, em mesas mistas):', JSON.stringify(vitorias));

console.log(`\n=== Resumo: ${passaram} testes passaram, ${falharam} falharam; ${simFalhas} simulações com erro ===`);
process.exit(falharam || simFalhas ? 1 : 0);