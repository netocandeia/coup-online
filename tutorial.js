// Tutorial guiado: uma partida curta, com cartas e moedas definidas, contra o Professor Bot.
// O servidor guarda em que passo você está, decide o que o bot faz e o que você pode clicar.

const TOTAL = 5;

const PASSOS = [
  {
    titulo: '1 de 5 · Renda',
    agir:
      'Bem-vindo ao Coup! 👑\n' +
      'Cada jogador começa com 2 cartas viradas para baixo (as suas influências, que só você vê) e algumas moedas. ' +
      'Quem perde as duas cartas está fora, e vence o último que sobrar.\n' +
      'Em cada turno você escolhe UMA ação. Comece pela mais simples: clique em Renda para pegar 1 moeda. ' +
      'Ninguém pode bloquear nem contestar essa ação.',
    espera: 'Muito bem! Agora é a vez do Professor Bot.',
    perm: { acoes: ['renda'] },
  },
  {
    titulo: '2 de 5 · Contestar um blefe',
    agir:
      'O Professor Bot disse que tem o Duque e quer cobrar Taxas (3 moedas).\n' +
      'No Coup você pode declarar QUALQUER personagem, mesmo sem ter a carta: isso é o blefe. ' +
      'Aqui eu sei a verdade: as cartas dele são Capitão e Assassino, então ele está blefando! Clique em Contestar.\n' +
      'Nesta mesa a contestação tem duas rodadas: ele decide se insiste ou desiste, e se insistir você contesta de novo para valer.',
    espera: 'Boa! Agora é a vez do Professor Bot. Observe o que ele vai fazer...',
    perm: { reacoes: ['contestar'] },
  },
  {
    titulo: '3 de 5 · Ação de personagem',
    agir:
      'Boa! O bot estava blefando e perdeu uma influência (agora ele só tem uma carta).\n' +
      'Agora é a sua vez. Você tem o Duque de verdade, então pode declarar Taxas e pegar 3 moedas. ' +
      'Se alguém contestar e você mostrar o Duque, quem contestou é que perde a influência.\n' +
      'Clique em Taxas.',
    espera: 'Você declarou Taxas. Veja se o bot contesta ou deixa passar...',
    perm: { acoes: ['taxas'] },
  },
  {
    titulo: '4 de 5 · Defender-se',
    agir:
      'O bot declarou o Assassino: ele paga 3 moedas para eliminar uma influência sua!\n' +
      'Desta vez ele realmente tem o Assassino, então contestar seria um erro e você perderia uma carta. ' +
      'Clique em Deixar passar para ir à próxima etapa: o bloqueio.',
    espera: 'Agora é a vez do Professor Bot. Observe o que ele vai fazer...',
    perm: { reacoes: ['passar'] },
  },
  {
    titulo: '5 de 5 · Golpe de Estado',
    agir:
      'Perfeito! O assassinato falhou e o bot gastou 3 moedas à toa.\n' +
      'Você tem 8 moedas. O Golpe de Estado custa 7, não pode ser bloqueado nem contestado, ' +
      'e elimina uma influência se você adivinhar um personagem do alvo. O bot só tem uma carta: o Assassino.\n' +
      'Clique em Golpe de Estado, escolha o Professor Bot e aposte em Assassino.',
    espera: 'Aguarde um instante...',
    perm: { acoes: ['golpe'], palpites: ['assassino'] },
  },
  {
    titulo: 'Tutorial concluído 🎉',
    agir:
      'Parabéns, você venceu!\n' +
      'Você viu: Renda, contestar um blefe (nas duas rodadas), uma ação de personagem, um bloqueio e o Golpe de Estado. ' +
      'Ainda faltam o Capitão (extorsão), o Embaixador e o Inquisidor: veja o botão ❓ Como jogar.\n' +
      'Que tal treinar contra alguns bots, ou chamar seus amigos?',
    espera: '',
    perm: {},
  },
];

const TEXTO_BLOQUEIO =
  'Agora você pode se defender: a Condessa bloqueia assassinatos contra você, e você tem uma na mão.\n' +
  'Clique em Bloquear como Condessa. (Mesmo sem a carta você poderia blefar um bloqueio, mas aqui você tem.)';

const TEXTO_DUVIDA =
  'Você contestou! Agora o Professor Bot decide: desistir da ação (ninguém perde nada) ou insistir.\n' +
  'Se ele insistir, você terá a chance de contestar de novo, e aí a carta dele é verificada.';

const TEXTO_SEGUNDA =
  'Ele insistiu! Agora vale de verdade: se você contestar de novo, a carta dele é verificada. ' +
  'Como eu sei que ele não tem o Duque, clique em Contestar de novo.\n' +
  'Se ele estiver blefando, perde uma influência.';

// coloca as cartas e as moedas do tutorial, trocando com o baralho para não perder nenhuma carta
function darCarta(g, jogador, idx, char) {
  const carta = jogador.cards[idx];
  if (carta.char === char) return;
  const i = g.deck.indexOf(char);
  if (i >= 0) {
    g.deck[i] = carta.char;
    carta.char = char;
    return;
  }
  for (const o of g.players) {
    if (o === jogador) continue;
    for (const c of o.cards) {
      if (!c.revealed && c.char === char) {
        c.char = carta.char;
        carta.char = char;
        return;
      }
    }
  }
}

function montar(g, humanoId, botId) {
  const h = g.byId(humanoId);
  const b = g.byId(botId);
  darCarta(g, h, 0, 'duque');
  darCarta(g, h, 1, 'condessa');
  darCarta(g, b, 0, 'capitao');
  darCarta(g, b, 1, 'assassino');
  h.coins = 4;
  b.coins = 4;
  g.turn = g.players.indexOf(h);
  g.logs.length = 0;
  g.log('🎓 Tutorial: você joga primeiro. Siga as dicas do professor!');
}

// avança o passo do tutorial conforme o que aconteceu na partida
function avancar(tut, g) {
  const h = g.byId(tut.humano);
  const b = g.byId(tut.bot);
  for (let i = 0; i < 6; i++) {
    const ocultasBot = b.cards.filter((c) => !c.revealed).length;
    let novo = tut.passo;
    if (g.phase === 'over') novo = 5;
    else if (tut.passo === 0 && (g.phase !== 'turn' || g.cur().id !== tut.humano)) novo = 1;
    else if (tut.passo === 1 && ocultasBot === 1) novo = 2;
    else if (tut.passo === 2 && h.coins >= 8) novo = 3;
    else if (tut.passo === 3 && g.phase === 'turn' && g.cur().id === tut.humano && b.coins <= 1) novo = 4;
    if (novo === tut.passo) break;
    tut.passo = novo;
  }
}

// o que a tela mostra: título, texto e o que você pode clicar agora
function dica(tut, g) {
  const passo = tut.passo;
  const def = PASSOS[Math.min(passo, PASSOS.length - 1)];
  const e = g.phase === 'over' ? null : g.esperando();
  const agindo = !!(e && e.ids.includes(tut.humano));
  const pd = g.pending;
  let texto = agindo || passo >= 5 ? def.agir : def.espera;
  let perm = def.perm;

  if (passo === 1 && pd) {
    if (pd.stage === 'defend') texto = TEXTO_DUVIDA;
    else if (agindo && (pd.rodada || 1) === 2) texto = TEXTO_SEGUNDA;
  }

  if (passo === 3) {
    const noBloqueio = g.phase === 'react' && pd && pd.stage === 'block';
    if (agindo && noBloqueio) texto = TEXTO_BLOQUEIO;
    perm = noBloqueio ? { bloqueios: ['condessa'] } : { reacoes: ['passar'] };
  }

  return {
    passo,
    total: TOTAL,
    titulo: def.titulo,
    texto,
    espera: !agindo && passo < 5,
    permitido: {
      acoes: perm.acoes || [],
      reacoes: perm.reacoes || [],
      bloqueios: perm.bloqueios || [],
      palpites: perm.palpites || [],
    },
  };
}

// o servidor só aceita a jogada do jogador se ela estiver no roteiro
function permitido(tut, g, evento, arg) {
  const p = dica(tut, g).permitido;
  if (evento === 'acao') {
    if (!arg || !p.acoes.includes(arg.type)) return false;
    return arg.type !== 'golpe' || p.palpites.includes(arg.guess);
  }
  if (evento === 'contestar' || evento === 'passar') return p.reacoes.includes(evento);
  if (evento === 'bloquear') return p.bloqueios.includes(arg);
  return false;
}

// o que o Professor Bot faz (o roteiro). Se não souber, devolve null e o bot normal decide.
function decidirBot(tut, g, botId) {
  const v = g.view(botId);
  const eu = v.players.find((p) => p.id === botId);
  switch (g.phase) {
    case 'turn':
      if (g.cur().id !== botId) return null;
      if (tut.passo === 1) return { evento: 'acao', arg: { type: 'taxas' } }; // blefe: não tem o Duque
      if (tut.passo === 3) return { evento: 'acao', arg: { type: 'assassinar', target: tut.humano } };
      return { evento: 'acao', arg: { type: 'renda' } };
    case 'react':
      if (!v.myReact) return null;
      if (v.myReact.defender) return { evento: 'insistir' }; // o professor insiste para você poder contestar de novo
      return { evento: 'passar' };
    case 'lose': {
      if (v.lose !== botId) return null;
      const ocultas = eu.cards.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0);
      const capitao = eu.cards.findIndex((c) => !c.revealed && c.char === 'capitao');
      return { evento: 'perder', arg: capitao >= 0 ? capitao : ocultas[0] };
    }
    default:
      return null;
  }
}

module.exports = { montar, avancar, dica, permitido, decidirBot };