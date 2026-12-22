const CHARS = ['duque', 'assassino', 'condessa', 'capitao', 'embaixador', 'inquisidor'];

const NOMES = {
  duque: 'Duque',
  assassino: 'Assassino',
  condessa: 'Condessa',
  capitao: 'Capitão',
  embaixador: 'Embaixador',
  inquisidor: 'Inquisidor',
};

const LABELS = {
  renda: 'Renda',
  ajuda_externa: 'Ajuda Externa',
  golpe: 'Golpe de Estado',
  taxas: 'Taxas',
  assassinar: 'Assassinar',
  extorquir: 'Extorquir',
  trocar: 'Trocar (Embaixador)',
  trocar_inq: 'Comprar 1 carta (Inquisidor)',
  examinar: 'Examinar carta (Inquisidor)',
};

const MAX_MOEDAS = 10;

// Contestação em duas rodadas: ao ser contestado, o jogador decide se insiste ou desiste.
// Troque por false para voltar à regra clássica (a 1ª contestação já verifica a carta).
const DUPLA_CONTESTACAO = true;
// Moedas que quem desiste paga (0 = de graça). Suba para 1 ou 2 se os blefes ficarem fáceis demais.
const DESISTIR_CUSTA = 0;

const ACTIONS = {
  renda: {},
  ajuda_externa: { blockedBy: ['duque'] },
  golpe: { cost: 7, needsTarget: true },
  taxas: { char: 'duque' },
  assassinar: { char: 'assassino', cost: 3, needsTarget: true, blockedBy: ['condessa'] },
  extorquir: { char: 'capitao', needsTarget: true, blockedBy: ['capitao', 'embaixador'] },
  trocar: { char: 'embaixador' },
  trocar_inq: { char: 'inquisidor' },
  examinar: { char: 'inquisidor', needsTarget: true },
};

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

class Game {
  constructor(lobbyPlayers) {
    const n = lobbyPlayers.length;
    const copies = n <= 6 ? 3 : n <= 8 ? 4 : 5;
    this.deck = [];
    for (const c of CHARS) for (let i = 0; i < copies; i++) this.deck.push(c);
    shuffle(this.deck);

    this.players = lobbyPlayers.map((p) => ({
      id: p.id,
      name: p.name,
      coins: 2,
      alive: true,
      cards: [
        { char: this.deck.pop(), revealed: false },
        { char: this.deck.pop(), revealed: false },
      ],
    }));

    this.turn = Math.floor(Math.random() * n);
    this.phase = 'turn'; // turn | react | lose | swap | exchange | inspect | over
    this.pending = null;
    this.loseInfo = null;
    this.swapInfo = null;
    this.winner = null;
    this.logs = [];
    this.logSeq = 0;
    this.eventos = []; // acontecimentos para a tela destacar (carta revelada, linhas, ícones...)
    this.eventoSeq = 0;
    this.duplaContestacao = DUPLA_CONTESTACAO;
    this.winnerId = null;
    this.ordem = []; // jogadores na ordem em que foram eliminados
    this.stats = {};
    this.players.forEach((p) => (this.stats[p.id] = { contestacoes: 0, acertos: 0 }));
    this.log(`A partida começou! ${this.cur().name} joga primeiro.`);
  }

  // ---------- utilidades ----------
  byId(id) { return this.players.find((p) => p.id === id); }
  cur() { return this.players[this.turn]; }
  alive() { return this.players.filter((p) => p.alive); }
  hidden(p) { return p.cards.filter((c) => !c.revealed).length; }

  log(msg) {
    this.logs.push(msg);
    this.logSeq++;
    if (this.logs.length > 80) this.logs.shift();
  }

  evento(e) {
    this.eventoSeq++;
    this.eventos.push({ seq: this.eventoSeq, ...e });
    if (this.eventos.length > 20) this.eventos.shift();
  }

  // Dá moedas respeitando o limite de 10. Retorna quantas foram realmente ganhas.
  ganhar(p, n) {
    const antes = p.coins;
    p.coins = Math.min(MAX_MOEDAS, p.coins + n);
    return p.coins - antes;
  }

  canBlock(id) {
    const pd = this.pending;
    const def = ACTIONS[pd.type];
    const p = this.byId(id);
    if (!def.blockedBy || !p || !p.alive || id === pd.actor) return false;
    return pd.type === 'ajuda_externa' || pd.target === id;
  }

  // Quem fez a alegação que está sendo contestada (o ator, ou quem bloqueou)
  reclamante() {
    const pd = this.pending;
    const estagio = pd.stage === 'defend' ? pd.disputa.stage : pd.stage;
    return estagio === 'blockchallenge' ? pd.blocker : pd.actor;
  }

  responders() {
    const pd = this.pending;
    const vivos = this.alive();
    if (pd.stage === 'defend') return vivos.filter((p) => p.id === this.reclamante());
    if (pd.stage === 'challenge') return vivos.filter((p) => p.id !== pd.actor);
    if (pd.stage === 'block') return vivos.filter((p) => this.canBlock(p.id));
    return vivos.filter((p) => p.id !== pd.blocker); // blockchallenge
  }

  // Se o jogador realmente tem o personagem, troca a carta por outra do baralho
  proveCard(player, char) {
    const card = player.cards.find((c) => !c.revealed && c.char === char);
    if (!card) {
      this.evento({ tipo: 'blefe', id: player.id, nome: player.name, char });
      return false;
    }
    this.evento({ tipo: 'prova', id: player.id, nome: player.name, char });
    this.deck.push(card.char);
    shuffle(this.deck);
    card.char = this.deck.pop();
    return true;
  }

  // Revela a carta, devolve ao baralho e compra outra
  trocarCarta(p, idx) {
    const carta = p.cards[idx];
    this.evento({ tipo: 'troca', id: p.id, nome: p.name, char: carta.char });
    this.log(`${p.name} revelou ${NOMES[carta.char]} e trocou a carta por outra do baralho.`);
    this.deck.push(carta.char);
    shuffle(this.deck);
    carta.char = this.deck.pop();
  }

  // ---------- ações do jogador ----------
  action(id, { type, target, guess } = {}) {
    if (this.phase !== 'turn') return 'Não é o momento de agir.';
    const p = this.cur();
    if (p.id !== id) return 'Não é a sua vez.';
    if (typeof type !== 'string' || !Object.hasOwn(ACTIONS, type)) return 'Ação inválida.';
    const def = ACTIONS[type];

    if (p.coins >= 10 && type !== 'golpe')
      return 'Com 10 ou mais moedas você é obrigado a dar Golpe de Estado.';
    if (def.cost && p.coins < def.cost) return 'Moedas insuficientes.';

    let t = null;
    if (def.needsTarget) {
      t = this.byId(target);
      if (!t || !t.alive || t.id === id) return 'Alvo inválido.';
    }

    if (type === 'golpe') {
      if (typeof guess !== 'string' || !CHARS.includes(guess))
        return 'Escolha o personagem que você acha que o alvo tem.';
    }

    if (type === 'renda') {
      this.ganhar(p, 1);
      this.log(`${p.name} pegou Renda (+1 moeda).`);
      this.endTurn();
      return null;
    }

    if (def.cost) p.coins -= def.cost; // as moedas são sempre gastas

    if (type === 'golpe') {
      this.log(`${p.name} deu Golpe de Estado em ${t.name}, apostando em ${NOMES[guess]}.`);
      this.evento({ tipo: 'acao', acao: 'golpe', de: p.id, para: t.id });
      const idx = t.cards.findIndex((c) => !c.revealed && c.char === guess);
      if (idx >= 0) {
        this.log(`${p.name} acertou! ${t.name} perde uma influência ${NOMES[guess]}.`);
        this.revealCard(t, idx);
        this.afterLoss({ type: 'endTurn' });
      } else {
        this.log(`${p.name} errou! ${t.name} não tem ${NOMES[guess]}. As 7 moedas foram gastas.`);
        const ocultas = t.cards.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0);
        if (ocultas.length === 1) {
          this.trocarCarta(t, ocultas[0]);
          this.endTurn();
        } else {
          this.phase = 'swap';
          this.swapInfo = { player: t.id };
          this.log(`${t.name} escolhe qual carta revelar e trocar.`);
        }
      }
      return null;
    }

    this.pending = {
      actor: id,
      type,
      target: t ? t.id : null,
      char: def.char || null,
      stage: def.char ? 'challenge' : 'block',
      blocker: null,
      blockChar: null,
      passed: [],
      drawn: null,
      options: null,
      inspect: null,
      rodada: 1, // 1ª ou 2ª rodada de contestação
      disputa: null, // quem contestou e em que etapa, enquanto o contestado decide
    };
    this.phase = 'react';

    if (type === 'assassinar' || type === 'extorquir') {
      this.evento({ tipo: 'acao', acao: type, de: id, para: t.id });
    }
    const alvo = t ? ` em ${t.name}` : '';
    const alega = def.char ? ` (diz ter ${NOMES[def.char]})` : '';
    this.log(`${p.name} usa ${LABELS[type]}${alvo}${alega}.`);
    return null;
  }

  pass(id) {
    if (this.phase !== 'react') return 'Nada a responder agora.';
    if (this.pending.stage === 'defend') return 'Escolha entre insistir e desistir.';
    if (!this.responders().some((r) => r.id === id)) return 'Você não pode responder agora.';
    if (!this.pending.passed.includes(id)) this.pending.passed.push(id);
    this.checkAllPassed();
    return null;
  }

  checkAllPassed() {
    const pd = this.pending;
    if (pd.stage === 'defend') return; // esperando o contestado decidir
    if (!this.responders().every((r) => pd.passed.includes(r.id))) return;
    if (pd.stage === 'challenge') this.advanceToBlock();
    else if (pd.stage === 'block') this.resolveAction();
    else {
      this.log(`O bloqueio de ${this.byId(pd.blocker).name} foi aceito. A ação falhou.`);
      this.endTurn();
    }
  }

  advanceToBlock() {
    const pd = this.pending;
    this.phase = 'react';
    pd.stage = 'block';
    pd.passed = [];
    pd.rodada = 1;
    pd.disputa = null;
    if (this.responders().length === 0) this.resolveAction();
  }

  challenge(id) {
    const pd = this.pending;
    if (this.phase !== 'react' || !['challenge', 'blockchallenge'].includes(pd.stage))
      return 'Não há nada para contestar agora.';
    if (!this.responders().some((r) => r.id === id)) return 'Você não pode contestar.';

    const ch = this.byId(id);
    const rodada = pd.rodada || 1;
    const emBloqueio = pd.stage === 'blockchallenge';
    const reclamante = this.byId(emBloqueio ? pd.blocker : pd.actor);

    // 1ª contestação (dupla contestação): ninguém revela carta; o contestado decide se insiste ou desiste
    if (this.duplaContestacao && rodada === 1) {
      pd.disputa = { stage: pd.stage, contestador: id };
      pd.stage = 'defend';
      pd.passed = [];
      this.evento({ tipo: 'contesta', de: id, para: reclamante.id, rodada: 1 });
      this.log(
        `${ch.name} contesta ${emBloqueio ? 'o bloqueio de ' : ''}${reclamante.name}! ${reclamante.name} decide se insiste ou desiste.`
      );
      return null;
    }

    // contestação valendo: a carta é verificada
    this.evento({ tipo: 'contesta', de: id, para: reclamante.id, rodada });
    this.stats[id].contestacoes++;
    if (!emBloqueio) {
      this.log(`${ch.name} contesta ${reclamante.name}!`);
      if (this.proveCard(reclamante, pd.char)) {
        this.log(`${reclamante.name} revelou ${NOMES[pd.char]}! ${ch.name} perde uma influência.`);
        this.startLose(id, { type: 'afterChallenge' });
      } else {
        this.stats[id].acertos++;
        this.log(`${reclamante.name} estava blefando e perde uma influência!`);
        this.startLose(pd.actor, { type: 'endTurn' });
      }
    } else {
      this.log(`${ch.name} contesta o bloqueio de ${reclamante.name}!`);
      if (this.proveCard(reclamante, pd.blockChar)) {
        this.log(`${reclamante.name} revelou ${NOMES[pd.blockChar]}! ${ch.name} perde uma influência. O bloqueio vale.`);
        this.startLose(id, { type: 'endTurn' });
      } else {
        this.stats[id].acertos++;
        this.log(`${reclamante.name} estava blefando no bloqueio e perde uma influência!`);
        this.startLose(pd.blocker, { type: 'resolveAction' });
      }
    }
    return null;
  }

  block(id, char) {
    const pd = this.pending;
    if (this.phase !== 'react' || pd.stage !== 'block') return 'Não é o momento de bloquear.';
    if (!this.canBlock(id)) return 'Você não pode bloquear esta ação.';
    if (!ACTIONS[pd.type].blockedBy.includes(char)) return 'Personagem inválido para este bloqueio.';
    pd.blocker = id;
    pd.blockChar = char;
    pd.stage = 'blockchallenge';
    pd.passed = [];
    pd.rodada = 1;
    pd.disputa = null;
    this.log(`${this.byId(id).name} bloqueia dizendo ter ${NOMES[char]}.`);
    return null;
  }

  // O contestado insiste: abre a 2ª rodada, em que todos podem contestar de novo
  insistir(id) {
    const pd = this.pending;
    if (this.phase !== 'react' || !pd || pd.stage !== 'defend') return 'Não há nada para decidir agora.';
    if (id !== this.reclamante()) return 'Só quem foi contestado decide.';
    const p = this.byId(id);
    pd.stage = pd.disputa.stage;
    pd.rodada = 2;
    pd.passed = [];
    this.log(`${p.name} insiste! Os outros jogadores podem contestar de novo.`);
    return null;
  }

  // O contestado desiste: ninguém revela carta nem perde influência
  desistir(id) {
    const pd = this.pending;
    if (this.phase !== 'react' || !pd || pd.stage !== 'defend') return 'Não há nada para decidir agora.';
    if (id !== this.reclamante()) return 'Só quem foi contestado decide.';
    const p = this.byId(id);
    const emBloqueio = pd.disputa.stage === 'blockchallenge';
    const custo = Math.min(DESISTIR_CUSTA, p.coins);
    p.coins -= custo;
    const extra = custo > 0 ? ` (pagou ${custo} moeda${custo > 1 ? 's' : ''})` : '';
    pd.disputa = null;
    pd.rodada = 1;
    if (emBloqueio) {
      pd.stage = 'block';
      this.log(`${p.name} desistiu do bloqueio${extra}. Ninguém perde influência e a ação continua.`);
      this.resolveAction();
    } else {
      this.log(`${p.name} desistiu da ação${extra}. Ninguém perde influência.`);
      this.endTurn();
    }
    return null;
  }

  chooseLose(id, idx) {
    if (this.phase !== 'lose' || this.loseInfo.player !== id)
      return 'Você não precisa perder influência agora.';
    const p = this.byId(id);
    if (!Number.isInteger(idx) || !p.cards[idx] || p.cards[idx].revealed) return 'Carta inválida.';
    const next = this.loseInfo.next;
    this.loseInfo = null;
    this.revealCard(p, idx);
    this.afterLoss(next);
    return null;
  }

  chooseExchange(id, idxs) {
    const pd = this.pending;
    if (this.phase !== 'exchange' || pd.actor !== id) return 'Não é o momento de trocar.';
    const actor = this.byId(id);
    const keep = this.hidden(actor);
    if (
      !Array.isArray(idxs) ||
      idxs.length !== keep ||
      new Set(idxs).size !== keep ||
      idxs.some((i) => !Number.isInteger(i) || i < 0 || i >= pd.options.length)
    )
      return `Escolha exatamente ${keep} carta(s).`;

    const kept = idxs.map((i) => pd.options[i]);
    const returned = pd.options.filter((_, i) => !idxs.includes(i));
    actor.cards.filter((c) => !c.revealed).forEach((c, i) => (c.char = kept[i]));
    this.deck.push(...returned);
    shuffle(this.deck);
    this.log(`${actor.name} trocou suas cartas.`);
    this.endTurn();
    return null;
  }

  // Golpe de Estado errado: o alvo escolhe qual carta revelar e trocar
  chooseSwap(id, idx) {
    if (this.phase !== 'swap' || this.swapInfo.player !== id)
      return 'Você não precisa trocar uma carta agora.';
    const p = this.byId(id);
    if (!Number.isInteger(idx) || !p.cards[idx] || p.cards[idx].revealed) return 'Carta inválida.';
    this.swapInfo = null;
    this.trocarCarta(p, idx);
    this.endTurn();
    return null;
  }

  // Inquisidor (examinar): o alvo escolhe qual carta mostrar
  inspectPick(id, idx) {
    const pd = this.pending;
    if (this.phase !== 'inspect' || pd.inspect.step !== 'pick' || pd.target !== id)
      return 'Você não precisa escolher uma carta agora.';
    const t = this.byId(id);
    if (!Number.isInteger(idx) || !t.cards[idx] || t.cards[idx].revealed) return 'Carta inválida.';
    pd.inspect.slot = idx;
    pd.inspect.step = 'decide';
    this.log(`${t.name} mostrou uma carta ao Inquisidor ${this.byId(pd.actor).name}.`);
    return null;
  }

  // Inquisidor (examinar): decide se força a troca
  inspectDecide(id, forcar) {
    const pd = this.pending;
    if (this.phase !== 'inspect' || pd.inspect.step !== 'decide' || pd.actor !== id)
      return 'Você não precisa decidir agora.';
    const t = this.byId(pd.target);
    const carta = t.cards[pd.inspect.slot];
    if (forcar) {
      this.deck.push(carta.char);
      shuffle(this.deck);
      carta.char = this.deck.pop();
      this.log(`${this.byId(pd.actor).name} forçou ${t.name} a trocar a carta por outra do baralho.`);
    } else {
      this.log(`${this.byId(pd.actor).name} deixou a carta com ${t.name}.`);
    }
    this.endTurn();
    return null;
  }

  // ---------- resolução ----------
  resolveAction() {
    const pd = this.pending;
    const actor = this.byId(pd.actor);
    const t = pd.target ? this.byId(pd.target) : null;

    switch (pd.type) {
      case 'ajuda_externa': {
        const g = this.ganhar(actor, 2);
        this.log(`${actor.name} recebeu Ajuda Externa (+${g}).`);
        return this.endTurn();
      }
      case 'taxas': {
        const g = this.ganhar(actor, 3);
        this.log(`${actor.name} cobrou Taxas (+${g}).`);
        return this.endTurn();
      }
      case 'assassinar':
        if (t && t.alive) {
          this.log(`${actor.name} assassinou uma influência de ${t.name}.`);
          return this.startLose(t.id, { type: 'endTurn' });
        }
        this.log('O assassinato não teve efeito (alvo já eliminado).');
        return this.endTurn();
      case 'extorquir':
        if (t && t.alive) {
          const n = Math.min(2, t.coins);
          t.coins -= n;
          const g = this.ganhar(actor, n);
          this.log(`${actor.name} extorquiu ${n} moeda(s) de ${t.name} e ficou com ${g}.`);
        }
        return this.endTurn();
      case 'trocar':
        pd.drawn = [this.deck.pop(), this.deck.pop()].filter(Boolean);
        pd.options = [...actor.cards.filter((c) => !c.revealed).map((c) => c.char), ...pd.drawn];
        this.phase = 'exchange';
        this.log(`${actor.name} está escolhendo cartas do Baralho da Corte.`);
        return;
      case 'trocar_inq':
        pd.drawn = [this.deck.pop()].filter(Boolean);
        pd.options = [...actor.cards.filter((c) => !c.revealed).map((c) => c.char), ...pd.drawn];
        this.phase = 'exchange';
        this.log(`${actor.name} (Inquisidor) comprou 1 carta do baralho.`);
        return;
      case 'examinar': {
        if (!t || !t.alive) {
          this.log('O exame não teve efeito (alvo já eliminado).');
          return this.endTurn();
        }
        const ocultas = t.cards.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0);
        pd.inspect = { step: 'pick', slot: null };
        this.phase = 'inspect';
        if (ocultas.length === 1) {
          pd.inspect.slot = ocultas[0];
          pd.inspect.step = 'decide';
          this.log(`${t.name} mostrou sua única carta ao Inquisidor ${actor.name}.`);
        } else {
          this.log(`${t.name} escolhe qual carta mostrar ao Inquisidor ${actor.name}.`);
        }
        return;
      }
    }
  }

  startLose(id, next) {
    const p = this.byId(id);
    const ocultas = p.cards.filter((c) => !c.revealed);
    if (!p.alive || ocultas.length === 0) return this.afterLoss(next);
    if (ocultas.length === 1) {
      this.revealCard(p, p.cards.indexOf(ocultas[0]));
      return this.afterLoss(next);
    }
    this.phase = 'lose';
    this.loseInfo = { player: id, next };
  }

  revealCard(p, idx) {
    p.cards[idx].revealed = true;
    this.evento({ tipo: 'perde', id: p.id, nome: p.name, char: p.cards[idx].char });
    this.log(`${p.name} perdeu a influência ${NOMES[p.cards[idx].char]}.`);
    if (this.hidden(p) === 0) {
      p.alive = false;
      p.coins = 0;
      this.ordem.push({ id: p.id, name: p.name });
      this.log(`${p.name} foi exilado!`);
    }
  }

  afterLoss(next) {
    if (this.checkWin()) return;
    // se quem fez a ação saiu da partida no meio do caminho, a ação é cancelada
    if (next.type !== 'endTurn' && this.pending && !this.byId(this.pending.actor).alive) {
      this.log('A ação foi cancelada porque o jogador saiu da partida.');
      return this.endTurn();
    }
    if (next.type === 'endTurn') this.endTurn();
    else if (next.type === 'resolveAction') this.resolveAction();
    else if (next.type === 'afterChallenge') this.advanceToBlock();
  }

  checkWin() {
    const vivos = this.alive();
    if (vivos.length === 1) {
      // se alguém estava no meio de uma troca, as cartas compradas voltam ao baralho
      if (this.pending && this.pending.drawn) {
        this.deck.push(...this.pending.drawn);
        this.pending.drawn = null;
      }
      this.phase = 'over';
      this.winner = vivos[0].name;
      this.winnerId = vivos[0].id;
      this.pending = null;
      this.log(`🏆 ${this.winner} venceu a partida!`);
      return true;
    }
    return false;
  }

  endTurn() {
    this.pending = null;
    if (this.checkWin()) return;
    do {
      this.turn = (this.turn + 1) % this.players.length;
    } while (!this.cur().alive);
    this.phase = 'turn';
    this.log(`Vez de ${this.cur().name}.`);
  }

  // ---------- cronômetro de turno ----------
  // Quem o jogo está esperando agora? (usado pelo servidor para o cronômetro e para os bots)
  esperando() {
    const pd = this.pending;
    const k = (txt) => `${txt}:${this.logSeq}`;
    switch (this.phase) {
      case 'turn':
        return { chave: k('turn:' + this.cur().id), ids: [this.cur().id] };
      case 'react': {
        const ids = this.responders().filter((r) => !pd.passed.includes(r.id)).map((r) => r.id);
        return ids.length ? { chave: k('react:' + pd.stage), ids } : null;
      }
      case 'lose':
        return { chave: k('lose:' + this.loseInfo.player), ids: [this.loseInfo.player] };
      case 'swap':
        return { chave: k('swap:' + this.swapInfo.player), ids: [this.swapInfo.player] };
      case 'exchange':
        return { chave: k('exchange'), ids: [pd.actor] };
      case 'inspect': {
        const quem = pd.inspect.step === 'pick' ? pd.target : pd.actor;
        return { chave: k('inspect:' + pd.inspect.step), ids: [quem] };
      }
      default:
        return null;
    }
  }

  cartaOcultaAleatoria(p) {
    const idx = p.cards.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0);
    return idx[Math.floor(Math.random() * idx.length)];
  }

  // Jogada automática quando o tempo acaba
  autoPlay(ids) {
    const nomes = ids.map((i) => this.byId(i)).filter(Boolean).map((p) => p.name).join(', ');
    this.log(`⏱️ Tempo esgotado! Jogada automática para ${nomes}.`);
    const pd = this.pending;
    const estagio = pd ? pd.stage : null;

    switch (this.phase) {
      case 'turn': {
        const p = this.cur();
        if (p.coins >= 10) {
          // com 10 moedas o Golpe é obrigatório: alvo e palpite sorteados
          const alvos = this.alive().filter((x) => x.id !== p.id);
          const alvo = alvos[Math.floor(Math.random() * alvos.length)];
          const palpite = CHARS[Math.floor(Math.random() * CHARS.length)];
          this.action(p.id, { type: 'golpe', target: alvo.id, guess: palpite });
        } else {
          this.action(p.id, { type: 'renda' });
        }
        break;
      }
      case 'react':
        if (pd.stage === 'defend') {
          this.insistir(this.reclamante()); // sem resposta, a ação segue em frente
          break;
        }
        for (const id of ids) {
          if (this.phase !== 'react' || this.pending !== pd || pd.stage !== estagio) break;
          this.pass(id);
        }
        break;
      case 'lose': {
        const p = this.byId(this.loseInfo.player);
        this.chooseLose(p.id, this.cartaOcultaAleatoria(p));
        break;
      }
      case 'swap': {
        const p = this.byId(this.swapInfo.player);
        this.chooseSwap(p.id, this.cartaOcultaAleatoria(p));
        break;
      }
      case 'exchange': {
        const keep = this.hidden(this.byId(pd.actor));
        this.chooseExchange(pd.actor, Array.from({ length: keep }, (_, i) => i));
        break;
      }
      case 'inspect': {
        if (pd.inspect.step === 'pick') {
          const t = this.byId(pd.target);
          this.inspectPick(t.id, this.cartaOcultaAleatoria(t));
        } else {
          this.inspectDecide(pd.actor, false);
        }
        break;
      }
    }
  }

  // ---------- desconexão ----------
  forfeit(id, motivo = 'saiu da partida.') {
    const p = this.byId(id);
    if (!p || !p.alive || this.phase === 'over') return;
    p.cards.forEach((c) => (c.revealed = true));
    p.alive = false;
    p.coins = 0;
    this.ordem.push({ id: p.id, name: p.name, saiu: true });
    this.log(`${p.name} ${motivo}`);
    if (this.checkWin()) return;

    const pd = this.pending;
    if (this.phase === 'turn' && this.cur().id === id) this.endTurn();
    else if (this.phase === 'react') {
      const noBloqueio =
        pd.stage === 'blockchallenge' || (pd.stage === 'defend' && pd.disputa && pd.disputa.stage === 'blockchallenge');
      if (id === pd.actor) this.endTurn();
      else if (noBloqueio && id === pd.blocker) this.resolveAction();
      else this.checkAllPassed();
    } else if (this.phase === 'lose' && this.loseInfo.player === id) {
      const next = this.loseInfo.next;
      this.loseInfo = null;
      this.afterLoss(next);
    } else if (this.phase === 'exchange' && pd.actor === id) {
      this.deck.push(...pd.drawn);
      shuffle(this.deck);
      this.endTurn();
    } else if (this.phase === 'inspect' && (pd.actor === id || pd.target === id)) {
      this.endTurn();
    } else if (this.phase === 'swap' && this.swapInfo.player === id) {
      this.swapInfo = null;
      this.endTurn();
    }
  }

  // ---------- o que cada jogador pode ver ----------
  view(viewerId) {
    const pd = this.pending;

    // o que eu posso responder agora (contestar, bloquear, deixar passar ou, se fui contestado, insistir/desistir)
    let myReact = null;
    if (this.phase === 'react') {
      const ok = this.responders().some((r) => r.id === viewerId) && !pd.passed.includes(viewerId);
      if (ok) {
        myReact = {
          stage: pd.stage,
          rodada: pd.rodada || 1,
          defender: pd.stage === 'defend',
          canChallenge: pd.stage === 'challenge' || pd.stage === 'blockchallenge',
          blockChars: pd.stage === 'block' ? ACTIONS[pd.type].blockedBy : [],
        };
      }
    }

    // Inquisidor examinando: só o Inquisidor vê a carta
    let inspect = null;
    let inspectChar = null;
    if (this.phase === 'inspect') {
      inspect = { step: pd.inspect.step, actor: pd.actor, target: pd.target };
      if (pd.inspect.step === 'decide' && viewerId === pd.actor) {
        inspectChar = this.byId(pd.target).cards[pd.inspect.slot].char;
      }
    }

    // resumo do fim da partida
    let resumo = null;
    if (this.phase === 'over') {
      const venc = this.players.find((p) => p.alive);
      const ranking = [];
      if (venc) ranking.push({ id: venc.id, name: venc.name });
      [...this.ordem].reverse().forEach((o) => ranking.push(o));
      resumo = {
        ranking,
        stats: this.players.map((p) => ({ id: p.id, name: p.name, ...this.stats[p.id] })),
      };
    }

    // quem já respondeu na janela de contestação/bloqueio
    let reacao = null;
    if (this.phase === 'react') {
      const rs = this.responders().map((r) => r.id);
      reacao = { responders: rs, passed: pd.passed.filter((id) => rs.includes(id)) };
    }

    return {
      phase: this.phase,
      turn: this.cur().id,
      winner: this.winner,
      logs: this.logs,
      logSeq: this.logSeq,
      deckCount: this.deck.length,
      dupla: this.duplaContestacao,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        coins: p.coins,
        alive: p.alive,
        cards: p.cards.map((c) =>
          c.revealed || p.id === viewerId
            ? { char: c.char, revealed: c.revealed }
            : { char: null, revealed: false }
        ),
      })),
      pending: pd
        ? {
            actor: pd.actor,
            type: pd.type,
            target: pd.target,
            char: pd.char,
            stage: pd.stage,
            blocker: pd.blocker,
            blockChar: pd.blockChar,
            rodada: pd.rodada || 1,
            disputa: pd.disputa ? { stage: pd.disputa.stage, contestador: pd.disputa.contestador } : null,
          }
        : null,
      lose: this.phase === 'lose' ? this.loseInfo.player : null,
      swap: this.phase === 'swap' ? this.swapInfo.player : null,
      options: this.phase === 'exchange' && pd.actor === viewerId ? pd.options : null,
      myReact,
      inspect,
      inspectChar,
      resumo,
      reacao,
      eventos: this.eventos.slice(-10),
      eventoSeq: this.eventoSeq,
    };
  }
}

module.exports = { Game };