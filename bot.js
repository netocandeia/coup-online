// Bots do Coup.
// Eles decidem usando só o que um jogador de verdade enxerga (a "view" do jogo):
// as próprias cartas, as cartas já reveladas, as moedas e o que está acontecendo na mesa.

const PERSONAGENS = ['duque', 'assassino', 'condessa', 'capitao', 'embaixador', 'inquisidor'];

// quanto vale cada carta para o bot (ele tenta manter as de maior valor)
const VALOR = { duque: 5, assassino: 4.5, capitao: 3.5, condessa: 3, inquisidor: 2.5, embaixador: 2 };

const NIVEIS = {
  facil: { blefe: 0.3, contesta: 0.06, contestaComigo: 0.2, bloqueiaBlefe: 0.2, golpe: 0.5, insisteBlefe: 0.4, memoria: false },
  esperto: { blefe: 0.45, contesta: 0.14, contestaComigo: 0.4, bloqueiaBlefe: 0.5, golpe: 0.8, insisteBlefe: 0.2, memoria: true },
};

const sorte = (p) => Math.random() < p;
const escolhe = (arr) => arr[Math.floor(Math.random() * arr.length)];

// escolhe um item sorteando com pesos
function ponderada(opcoes) {
  const validas = opcoes.filter((o) => o.peso > 0);
  if (!validas.length) return null;
  const total = validas.reduce((s, o) => s + o.peso, 0);
  let r = Math.random() * total;
  for (const o of validas) {
    r -= o.peso;
    if (r <= 0) return o.item;
  }
  return validas[validas.length - 1].item;
}

function indicesOcultos(p) {
  return p.cards.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0);
}

function contexto(v, botId) {
  const eu = v.players.find((p) => p.id === botId);
  const n = v.players.length;
  const copias = n <= 6 ? 3 : n <= 8 ? 4 : 5;
  const minhas = eu.cards.filter((c) => !c.revealed).map((c) => c.char);
  const reveladas = {};
  v.players.forEach((p) =>
    p.cards.forEach((c) => {
      if (c.revealed && c.char) reveladas[c.char] = (reveladas[c.char] || 0) + 1;
    })
  );
  const vivos = v.players.filter((p) => p.alive && p.id !== botId);
  return { eu, n, copias, minhas, reveladas, vivos };
}

// quantas cópias desse personagem eu sei que estão em outro lugar (na minha mão ou reveladas)
function conhecidas(ctx, ch) {
  return (ctx.reveladas[ch] || 0) + ctx.minhas.filter((c) => c === ch).length;
}

function escolherAlvo(lista) {
  return ponderada(
    lista.map((p) => ({
      item: p,
      peso: 1 + p.coins * 0.4 + (indicesOcultos(p).length === 1 ? 1.5 : 0),
    }))
  );
}

function palpite(ctx, cfg) {
  return ponderada(
    PERSONAGENS.map((ch) => ({
      item: ch,
      peso: cfg.memoria ? Math.max(0.2, ctx.copias - conhecidas(ctx, ch)) : 1,
    }))
  );
}

// qual carta perder (ou mostrar): a menos valiosa. O bot iniciante escolhe ao acaso.
function cartaParaPerder(ctx, cfg) {
  const idx = indicesOcultos(ctx.eu);
  if (!cfg.memoria) return escolhe(idx);
  let melhor = idx[0];
  let menor = Infinity;
  idx.forEach((i) => {
    const valor = (VALOR[ctx.eu.cards[i].char] || 3) + Math.random() * 0.5;
    if (valor < menor) {
      menor = valor;
      melhor = i;
    }
  });
  return melhor;
}

function escolherTroca(v, ctx, cfg) {
  const opcoes = v.options.map((ch, i) => ({
    i,
    valor: (VALOR[ch] || 3) + Math.random() * (cfg.memoria ? 0.3 : 4),
  }));
  opcoes.sort((a, b) => b.valor - a.valor);
  return { evento: 'trocar', arg: opcoes.slice(0, ctx.minhas.length).map((o) => o.i) };
}

function jogadaDoTurno(ctx, cfg) {
  const { eu, vivos } = ctx;
  const tem = (ch) => ctx.minhas.includes(ch);
  const possivel = (ch) => !cfg.memoria || (ctx.reveladas[ch] || 0) < ctx.copias;
  // com a carta: peso cheio. Sem a carta: só blefa de vez em quando.
  const peso = (ch, base) => (tem(ch) ? base : possivel(ch) ? base * cfg.blefe : 0);

  if (eu.coins >= 10 || (eu.coins >= 7 && sorte(cfg.golpe))) {
    const alvo = escolherAlvo(vivos);
    return { evento: 'acao', arg: { type: 'golpe', target: alvo.id, guess: palpite(ctx, cfg) } };
  }

  const alvo = escolherAlvo(vivos);
  const opcoes = [
    { item: { type: 'renda' }, peso: 1 },
    { item: { type: 'ajuda_externa' }, peso: 1.4 },
    { item: { type: 'taxas' }, peso: peso('duque', 3) },
    { item: { type: 'trocar' }, peso: peso('embaixador', 1.2) },
    { item: { type: 'trocar_inq' }, peso: peso('inquisidor', 1.2) },
    { item: { type: 'examinar', target: alvo.id }, peso: peso('inquisidor', 1) },
  ];
  if (eu.coins >= 3) opcoes.push({ item: { type: 'assassinar', target: alvo.id }, peso: peso('assassino', 3.5) });
  const ricos = vivos.filter((p) => p.coins >= 1);
  if (ricos.length) {
    opcoes.push({ item: { type: 'extorquir', target: escolherAlvo(ricos).id }, peso: peso('capitao', 2.6) });
  }

  return { evento: 'acao', arg: ponderada(opcoes) || { type: 'renda' } };
}

// devo contestar quem diz ter esse personagem?
function deveContestar(ctx, cfg, char, comigo, v) {
  const pd = v.pending;
  const rodada = pd.rodada || 1;
  let p = comigo ? cfg.contestaComigo : cfg.contesta;

  if (v.dupla && rodada === 1) {
    p = Math.min(0.9, p * 1.6); // a 1ª contestação não custa nada: é só um "será mesmo?"
  } else if (rodada === 2) {
    const fuiEu = pd.disputa && pd.disputa.contestador === ctx.eu.id;
    p = fuiEu ? Math.max(p, 0.55) : p * 0.7; // quem insistiu parece confiante
  }

  if (cfg.memoria) {
    const fora = conhecidas(ctx, char);
    if (fora >= ctx.copias) return true; // todas as cópias estão em outro lugar: é blefe certo
    if (fora === ctx.copias - 1) p += 0.25; // só resta uma cópia
  }
  const semRisco = v.dupla && rodada === 1;
  if (ctx.minhas.length === 1 && !semRisco) p *= 0.5; // contestar errado me eliminaria
  return sorte(Math.max(0, Math.min(0.9, p)));
}

// fui contestado: insisto ou desisto?
function decidirInsistencia(v, ctx, cfg) {
  const pd = v.pending;
  const char = pd.disputa && pd.disputa.stage === 'blockchallenge' ? pd.blockChar : pd.char;
  const tenho = ctx.minhas.includes(char);
  let p = tenho ? 0.97 : cfg.insisteBlefe;
  if (!tenho && cfg.memoria && (ctx.reveladas[char] || 0) >= ctx.copias) p = 0.02; // todos sabem que é blefe
  return sorte(p) ? { evento: 'insistir' } : { evento: 'desistir' };
}

function reagir(v, ctx, cfg) {
  const r = v.myReact;
  const pd = v.pending;
  const euId = ctx.eu.id;
  const passar = { evento: 'passar' };

  if (r.defender) return decidirInsistencia(v, ctx, cfg);

  if (r.stage === 'challenge') {
    if (!r.canChallenge || !pd.char) return passar;
    return deveContestar(ctx, cfg, pd.char, pd.target === euId, v) ? { evento: 'contestar' } : passar;
  }

  if (r.stage === 'block') {
    let chars = r.blockChars.slice();
    if (!chars.length) return passar;
    const comigo = pd.target === euId;
    const tenho = chars.find((ch) => ctx.minhas.includes(ch));
    if (tenho) return sorte(0.95) ? { evento: 'bloquear', arg: tenho } : passar;

    // sem a carta: só blefa o bloqueio às vezes (e mais quando é uma questão de vida ou morte)
    if (cfg.memoria) chars = chars.filter((ch) => (ctx.reveladas[ch] || 0) < ctx.copias);
    if (!chars.length) return passar;
    let p = cfg.bloqueiaBlefe;
    if (!comigo) p *= 0.3;
    else if (pd.type === 'assassinar') p = ctx.minhas.length === 1 ? 0.95 : Math.min(0.9, p + 0.35);
    return sorte(p) ? { evento: 'bloquear', arg: escolhe(chars) } : passar;
  }

  // blockchallenge: contestar o bloqueio de outro jogador
  return deveContestar(ctx, cfg, pd.blockChar, pd.actor === euId, v) ? { evento: 'contestar' } : passar;
}


function inspecionar(v, ctx, cfg, botId) {
  const ins = v.inspect;
  if (!ins) return null;
  if (ins.step === 'pick' && ins.target === botId) {
    return { evento: 'inspecionar_escolher', arg: cartaParaPerder(ctx, cfg) };
  }
  if (ins.step === 'decide' && ins.actor === botId) {
    const chanceDeForcar = (VALOR[v.inspectChar] || 3) >= 4 ? 0.85 : 0.25;
    return { evento: 'inspecionar_decidir', arg: sorte(chanceDeForcar) };
  }
  return null;
}

// Devolve a jogada do bot: { evento, arg } (o mesmo que um jogador enviaria), ou null.
function decidir(v, botId, nivel) {
  const cfg = NIVEIS[nivel] || NIVEIS.facil;
  const ctx = contexto(v, botId);
  switch (v.phase) {
    case 'turn':
      return v.turn === botId ? jogadaDoTurno(ctx, cfg) : null;
    case 'react':
      return v.myReact ? reagir(v, ctx, cfg) : null;
    case 'lose':
      return v.lose === botId ? { evento: 'perder', arg: cartaParaPerder(ctx, cfg) } : null;
    case 'swap':
      return v.swap === botId ? { evento: 'golpe_trocar', arg: cartaParaPerder(ctx, cfg) } : null;
    case 'exchange':
      return v.options ? escolherTroca(v, ctx, cfg) : null;
    case 'inspect':
      return inspecionar(v, ctx, cfg, botId);
    default:
      return null;
  }
}

module.exports = { decidir, NIVEIS };