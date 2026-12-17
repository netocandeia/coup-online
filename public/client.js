// ================= identidade (permite reconectar) =================
function lerSessao(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
function gravarSessao(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
function lerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function gravarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

function gerarToken() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

let token = lerSessao('coup_token');
if (!token) {
  token = gerarToken();
  gravarSessao('coup_token', token);
}

const socket = io({ auth: { token } });
let meuId = null;
let souEspectador = false;

// ================= constantes =================
const NOMES = {
  duque: 'Duque',
  assassino: 'Assassino',
  condessa: 'Condessa',
  capitao: 'Capitão',
  embaixador: 'Embaixador',
  inquisidor: 'Inquisidor',
};
const COR = {
  duque: '#7b4fb3',
  assassino: '#3a3a3a',
  condessa: '#b3262e',
  capitao: '#2a6fb0',
  embaixador: '#2e8b57',
  inquisidor: '#b8860b',
};
const ACOES = {
  renda: 'Renda (+1)',
  ajuda_externa: 'Ajuda Externa (+2)',
  golpe: 'Golpe de Estado (-7)',
  taxas: 'Taxas · Duque (+3)',
  assassinar: 'Assassinar · Assassino (-3)',
  extorquir: 'Extorquir · Capitão (+2)',
  trocar: 'Trocar · Embaixador',
  trocar_inq: 'Comprar 1 carta · Inquisidor',
  examinar: 'Examinar carta · Inquisidor',
};
const CUSTO = { golpe: 7, assassinar: 3 };
const COM_ALVO = ['golpe', 'assassinar', 'extorquir', 'examinar'];
const REACOES = ['😈', '🤔', '😱', '😂', '👏', '😡', '🤫', '👑'];

const $ = (id) => document.getElementById(id);

function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
}

// ================= estado local =================
let ultimo = null; // último estado recebido (usado pelo botão Cancelar)
let cartasAnteriores = {};
let moedasAnteriores = {};
let logSeqAnterior = null;
let faseAnterior = null;
let agiaAntes = false;
let chatMsgs = [];

function resetarEstado() {
  cartasAnteriores = {};
  moedasAnteriores = {};
  logSeqAnterior = null;
  faseAnterior = null;
  agiaAntes = false;
  piscar(false);
}

// ================= sons (gerados pelo navegador) =================
let ctxAudio = null;
let mudo = lerLocal('coup_mudo') === '1';

function audio() {
  if (!ctxAudio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctxAudio = new AC();
  }
  if (ctxAudio.state === 'suspended') ctxAudio.resume();
  return ctxAudio;
}
// O navegador só libera o som depois de um clique ou toque
document.addEventListener('pointerdown', () => audio());

function tom(freq, dur, tipo, vol, atraso) {
  if (mudo) return;
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime + (atraso || 0);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = tipo || 'sine';
  o.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol || 0.15, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

const SONS = {
  virar: () => { tom(220, 0.12, 'triangle', 0.2); tom(160, 0.15, 'triangle', 0.15, 0.08); },
  moeda: () => { tom(988, 0.08, 'square', 0.07); tom(1319, 0.18, 'square', 0.07, 0.08); },
  contesta: () => { tom(330, 0.15, 'sawtooth', 0.1); tom(247, 0.25, 'sawtooth', 0.1, 0.15); },
  vitoria: () => { [523, 659, 784, 1047].forEach((f, i) => tom(f, 0.25, 'triangle', 0.15, i * 0.15)); },
  vez: () => { tom(784, 0.12, 'sine', 0.18); tom(1047, 0.2, 'sine', 0.18, 0.13); },
};
function som(nome) { if (SONS[nome]) SONS[nome](); }

function atualizarBotaoSom() { $('btn-som').textContent = mudo ? '🔇' : '🔊'; }
$('btn-som').onclick = () => {
  mudo = !mudo;
  gravarLocal('coup_mudo', mudo ? '1' : '0');
  atualizarBotaoSom();
  if (!mudo) som('vez');
};
atualizarBotaoSom();

// ================= aviso no título da aba =================
const tituloOriginal = document.title;
let piscaTimer = null;
function piscar(ligado, texto) {
  if (ligado) {
    if (piscaTimer) return;
    let alt = false;
    piscaTimer = setInterval(() => {
      alt = !alt;
      document.title = alt ? texto : tituloOriginal;
    }, 900);
  } else if (piscaTimer) {
    clearInterval(piscaTimer);
    piscaTimer = null;
    document.title = tituloOriginal;
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) piscar(false); });

// ================= telas =================
function mostrar(tela) {
  for (const t of ['tela-inicio', 'tela-lobby', 'tela-jogo']) $(t).classList.toggle('hidden', t !== tela);
  const slot = tela === 'tela-lobby' ? $('lobby-chat-slot') : tela === 'tela-jogo' ? $('jogo-chat-slot') : null;
  const box = $('chat-box');
  if (slot) {
    if (box.parentNode !== slot) slot.appendChild(box);
    box.classList.remove('hidden');
    renderChat();
  } else {
    box.classList.add('hidden');
  }
}

function toast(msg) {
  const e = $('erro');
  e.textContent = msg;
  e.style.display = 'block';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (e.style.display = 'none'), 3500);
}

// ================= conexão =================
socket.on('connect', () => $('conexao').classList.add('hidden'));
socket.on('disconnect', () => $('conexao').classList.remove('hidden'));
socket.on('erro', toast);
socket.on('aviso', toast);
socket.on('sem_sala', () => { resetarEstado(); mostrar('tela-inicio'); });
socket.on('sala_encerrada', () => { resetarEstado(); mostrar('tela-inicio'); toast('A sala foi encerrada.'); });

// ================= carta de consulta =================
$('ref-carta').onclick = () => $('ref-carta').classList.toggle('virada');

// ================= início e lobby =================
$('nome').value = lerLocal('coup_nome') || '';
function nomeDigitado() {
  const n = $('nome').value.trim();
  gravarLocal('coup_nome', n);
  return n;
}
$('btn-criar').onclick = () => socket.emit('criar_sala', nomeDigitado());
$('btn-entrar').onclick = () => socket.emit('entrar_sala', { code: $('codigo').value, nome: nomeDigitado() });
$('btn-iniciar').onclick = () => socket.emit('iniciar');
$('btn-sair-lobby').onclick = () => socket.emit('sair');
$('btn-sair').onclick = () => {
  if (souEspectador || confirm('Sair da partida? Você será eliminado.')) socket.emit('sair');
};

socket.on('lobby', (d) => {
  meuId = d.meuId;
  souEspectador = false;
  chatMsgs = d.chat || [];
  resetarEstado();
  mostrar('tela-lobby');
  $('lobby-codigo').textContent = d.code;
  const ul = $('lobby-lista');
  ul.innerHTML = '';
  d.players.forEach((p) =>
    ul.appendChild(el('li', '', p.name + (p.id === d.host ? ' 👑' : '') + (p.online === false ? ' 📴' : '') + (p.id === meuId ? ' (você)' : '')))
  );
  const souHost = d.host === meuId;
  $('btn-iniciar').classList.toggle('hidden', !souHost);
  $('lobby-aviso').textContent = souHost ? 'Mínimo de 2 jogadores.' : 'Aguardando o anfitrião iniciar...';
});

// ================= chat e reações =================
function renderChat() {
  const box = $('chat-msgs');
  box.innerHTML = '';
  chatMsgs.forEach((m) => {
    const l = el('div', 'cmsg');
    l.appendChild(el('b', '', m.nome + (m.espectador ? ' 👁' : '') + ': '));
    l.appendChild(document.createTextNode(m.texto));
    box.appendChild(l);
  });
  box.scrollTop = box.scrollHeight;
}
socket.on('chat', (m) => {
  chatMsgs.push(m);
  if (chatMsgs.length > 50) chatMsgs.shift();
  renderChat();
});
function enviarChat() {
  const i = $('chat-input');
  const t = i.value.trim();
  if (!t) return;
  socket.emit('chat', t);
  i.value = '';
}
$('chat-enviar').onclick = enviarChat;
$('chat-input').onkeydown = (e) => { if (e.key === 'Enter') enviarChat(); };

REACOES.forEach((emoji) => {
  const b = el('button', 'mini reacao-btn', emoji);
  b.onclick = () => socket.emit('reacao', emoji);
  $('reacoes').appendChild(b);
});

socket.on('reacao', ({ id, emoji }) => {
  const box = document.querySelector('#mesa .jogador[data-id="' + id + '"]');
  if (!box) return;
  const r = box.getBoundingClientRect();
  const f = el('div', 'reacao-flutuante', emoji);
  f.style.left = r.left + r.width / 2 + 'px';
  f.style.top = r.top + 'px';
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 1700);
});

// ================= histórico colorido =================
function classificarLog(t) {
  if (t.includes('🏆')) return ['vitoria', '🏆'];
  if (t.startsWith('Vez de ')) return ['turno', '▶️'];
  if (t.includes(' contesta ')) return ['contesta', '⚔️'];
  if (t.includes('estava blefando')) return ['contesta', '🎭'];
  if (t.includes('Golpe de Estado') || t.includes('acertou') || t.includes('errou')) return ['golpe', '💥'];
  if (t.includes('perdeu a influência') || t.includes('foi exilado') || t.includes('saiu da partida')) return ['perda', '💀'];
  if (t.includes('revelou')) return ['contesta', '🃏'];
  if (t.includes('bloque')) return ['bloqueio', '🛡️'];
  if (/moeda|Renda|Ajuda Externa|Taxas/.test(t)) return ['moeda', '🪙'];
  if (/baralho|Baralho|trocou|Inquisidor|carta/.test(t)) return ['troca', '🔄'];
  return ['info', '•'];
}

// ================= animações =================
function centroDe(e) {
  let r = e.getBoundingClientRect();
  if (!r.width && !r.height) r = $('mesa').getBoundingClientRect(); // elemento escondido (layout em grade)
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function voar(origem, destino, conteudo, cls) {
  if (!origem || !destino) return;
  const a = centroDe(origem);
  const b = centroDe(destino);
  const f = el('div', 'voando ' + (cls || ''), conteudo || '');
  f.style.left = a.x + 'px';
  f.style.top = a.y + 'px';
  document.body.appendChild(f);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      f.style.transform = 'translate(' + (b.x - a.x) + 'px, ' + (b.y - a.y) + 'px) scale(.8)';
    })
  );
  setTimeout(() => f.remove(), 1000);
}

function noJogador(id) {
  return document.querySelector('#mesa .jogador[data-id="' + id + '"]');
}

function animarMoedas(mudancas) {
  const centro = document.querySelector('#mesa .centro');
  const ganhos = mudancas.filter((m) => m.dif > 0);
  const perdas = mudancas.filter((m) => m.dif < 0);
  const lanca = (de, para, qtd) => {
    for (let i = 0; i < Math.min(qtd, 5); i++) setTimeout(() => voar(de, para, '🪙'), i * 90);
  };
  if (ganhos.length === 1 && perdas.length === 1) {
    lanca(noJogador(perdas[0].id), noJogador(ganhos[0].id), ganhos[0].dif); // extorsão
    return;
  }
  ganhos.forEach((g) => lanca(centro, noJogador(g.id), g.dif)); // do tesouro para o jogador
  perdas.forEach((l) => lanca(noJogador(l.id), centro, -l.dif)); // do jogador para o tesouro
}

const SUFIXOS_BARALHO = [
  [' está escolhendo cartas do Baralho da Corte.', 2],
  [' (Inquisidor) comprou 1 carta do baralho.', 1],
  [' trocou a carta por outra do baralho.', 1],
];
function animarCartasDoBaralho(s, novas) {
  const centro = document.querySelector('#mesa .centro');
  novas.forEach((linha) => {
    SUFIXOS_BARALHO.forEach(([suf, qtd]) => {
      if (!linha.endsWith(suf)) return;
      const p = s.players.find((x) => linha.startsWith(x.name + ' '));
      if (!p) return;
      for (let i = 0; i < qtd; i++) setTimeout(() => voar(centro, noJogador(p.id), '', 'carta-voando'), i * 150);
    });
  });
}

// ================= jogo =================
socket.on('state', (d) => renderJogo(d));

function cartaEl(c, minha, animar) {
  const e = el(
    'div',
    'carta' + (c.revealed ? ' revelada' : '') + (minha && c.char ? ' minha' : '') + (animar ? ' virando' : '')
  );
  const img = el('img');
  img.src = c.char ? 'img/' + c.char + '.png' : 'img/verso.png';
  img.alt = c.char ? NOMES[c.char] : 'Carta oculta';
  img.draggable = false;
  img.onerror = () => {
    e.textContent = c.char ? NOMES[c.char] : '?';
    if (c.char) e.style.background = COR[c.char];
  };
  e.appendChild(img);
  if (c.char) e.appendChild(el('span', 'nome-carta', NOMES[c.char]));
  return e;
}

function nomeDe(s, id) {
  const p = s.players.find((x) => x.id === id);
  return p ? p.name : '?';
}

function descrever(s) {
  const pd = s.pending;
  if (!pd) return '';
  if (pd.stage === 'blockchallenge') return nomeDe(s, pd.blocker) + ' bloqueia dizendo ter ' + NOMES[pd.blockChar] + '.';
  let t = nomeDe(s, pd.actor) + ' usa ' + ACOES[pd.type];
  if (pd.target) t += ' em ' + nomeDe(s, pd.target);
  if (pd.char) t += ' — diz ter ' + NOMES[pd.char];
  return t;
}

function precisaAgir(s) {
  if (s.phase === 'over') return false;
  const eu = s.players.find((p) => p.id === meuId);
  if (!eu || !eu.alive) return false;
  if (s.phase === 'turn' && s.turn === meuId) return true;
  if (s.myReact) return true;
  if (s.phase === 'lose' && s.lose === meuId) return true;
  if (s.phase === 'swap' && s.swap === meuId) return true;
  if (s.options) return true;
  if (s.phase === 'inspect' && s.inspect) {
    if (s.inspect.step === 'pick' && s.inspect.target === meuId) return true;
    if (s.inspect.step === 'decide' && s.inspect.actor === meuId) return true;
  }
  return false;
}

function renderJogo(d) {
  ultimo = d;
  meuId = d.meuId;
  souEspectador = !!d.souEspectador;
  chatMsgs = d.chat || chatMsgs;
  const s = d.jogo;
  mostrar('tela-jogo');
  const eu = s.players.find((p) => p.id === meuId);

  $('barra-info').textContent =
    'Sala ' + d.code + (d.espectadores ? ' · 👁 ' + d.espectadores : '') + (souEspectador ? ' · Você está assistindo' : '');

  // ----- linhas novas do histórico (para sons e animações) -----
  let novas = [];
  if (logSeqAnterior !== null && s.logSeq > logSeqAnterior) {
    novas = s.logs.slice(-Math.min(s.logs.length, s.logSeq - logSeqAnterior));
  }
  logSeqAnterior = s.logSeq;

  // ----- mesa em círculo -----
  const mesa = $('mesa');
  mesa.innerHTML = '';
  mesa.appendChild(el('div', 'tapete'));
  const centro = el('div', 'centro');
  centro.appendChild(el('div', 'centro-titulo', 'Baralho'));
  centro.appendChild(el('div', 'centro-num', String(s.deckCount)));
  mesa.appendChild(centro);

  const n = s.players.length;
  const meuIdx = Math.max(0, s.players.findIndex((p) => p.id === meuId));
  const cartasAgora = {};
  let algumVirou = false;

  s.players.forEach((p, k) => {
    const rel = (k - meuIdx + n) % n; // você sempre fica embaixo
    const ang = Math.PI / 2 + (rel * 2 * Math.PI) / n;
    const x = 50 + 40 * Math.cos(ang);
    const y = 50 + 34 * Math.sin(ang);
    const ehVez = p.id === s.turn && s.phase !== 'over' && p.alive;

    const box = el(
      'div',
      'jogador' + (ehVez ? ' vez' : '') + (p.alive ? '' : ' morto') + (p.id === meuId ? ' eu' : '') + (p.online === false && p.alive ? ' offline' : '')
    );
    box.dataset.id = p.id;
    box.style.left = x + '%';
    box.style.top = y + '%';
    if (ehVez) box.appendChild(el('div', 'selo-vez', 'VEZ'));
    box.appendChild(
      el('div', 'nome', p.name + (p.id === meuId ? ' (você)' : '') + (p.online === false && p.alive ? ' 📴' : ''))
    );
    box.appendChild(el('div', 'moedas', '🪙 ' + p.coins));

    const cartas = el('div', 'cartas');
    p.cards.forEach((c, i) => {
      const chave = p.id + ':' + i;
      cartasAgora[chave] = c.revealed;
      const virou = cartasAnteriores[chave] === false && c.revealed;
      if (virou) algumVirou = true;
      cartas.appendChild(cartaEl(c, p.id === meuId, virou));
    });
    box.appendChild(cartas);
    mesa.appendChild(box);
  });
  cartasAnteriores = cartasAgora;

  // ----- mudanças de moedas -----
  const mudancas = [];
  s.players.forEach((p) => {
    const antes = moedasAnteriores[p.id];
    if (antes !== undefined && antes !== p.coins) mudancas.push({ id: p.id, dif: p.coins - antes });
  });
  moedasAnteriores = {};
  s.players.forEach((p) => (moedasAnteriores[p.id] = p.coins));

  // ----- painel de ações -----
  const painel = $('acoes');
  painel.innerHTML = '';
  painel.classList.toggle('sua-vez', s.phase === 'turn' && s.turn === meuId && !!eu && eu.alive);
  const info = el('div', 'info');
  painel.appendChild(info);

  if (s.phase === 'over') {
    info.textContent = '🏆 ' + s.winner + ' venceu!';
    if (d.host === meuId) {
      const b = el('button', '', 'Jogar novamente');
      b.onclick = () => socket.emit('reiniciar');
      painel.appendChild(b);
    } else {
      painel.appendChild(el('div', '', 'Aguardando o anfitrião reiniciar...'));
    }
  } else if (s.phase === 'lose') {
    if (s.lose === meuId) {
      info.textContent = 'Você perdeu uma influência. Escolha qual carta revelar:';
      const linha = el('div', 'cartas');
      eu.cards.forEach((c, i) => {
        if (c.revealed) return;
        const ce = cartaEl(c, true);
        ce.classList.add('clicavel');
        ce.onclick = () => socket.emit('perder', i);
        linha.appendChild(ce);
      });
      painel.appendChild(linha);
    } else {
      info.textContent = nomeDe(s, s.lose) + ' está escolhendo qual influência perder...';
    }
  } else if (s.phase === 'swap') {
    if (s.swap === meuId) {
      info.textContent = 'O Golpe de Estado errou o palpite. Escolha qual carta revelar e trocar por outra do baralho:';
      const linha = el('div', 'cartas');
      eu.cards.forEach((c, i) => {
        if (c.revealed) return;
        const ce = cartaEl(c, true);
        ce.classList.add('clicavel');
        ce.onclick = () => socket.emit('golpe_trocar', i);
        linha.appendChild(ce);
      });
      painel.appendChild(linha);
    } else {
      info.textContent = nomeDe(s, s.swap) + ' está escolhendo qual carta revelar e trocar...';
    }
  } else if (s.phase === 'exchange') {
    if (s.options) {
      const manter = eu.cards.filter((c) => !c.revealed).length;
      info.textContent = 'Escolha ' + manter + ' carta(s) para manter:';
      const marcadas = new Set();
      const linha = el('div', 'cartas');
      s.options.forEach((char, i) => {
        const ce = cartaEl({ char, revealed: false }, true);
        ce.classList.add('clicavel');
        ce.onclick = () => {
          if (marcadas.has(i)) { marcadas.delete(i); ce.style.outline = ''; }
          else if (marcadas.size < manter) { marcadas.add(i); ce.style.outline = '4px solid #51cf66'; }
        };
        linha.appendChild(ce);
      });
      painel.appendChild(linha);
      const ok = el('button', '', 'Confirmar');
      ok.onclick = () => socket.emit('trocar', [...marcadas]);
      painel.appendChild(ok);
    } else {
      info.textContent = nomeDe(s, s.turn) + ' está trocando cartas...';
    }
  } else if (s.phase === 'inspect') {
    const ins = s.inspect;
    if (ins.step === 'pick' && ins.target === meuId) {
      info.textContent = 'O Inquisidor ' + nomeDe(s, ins.actor) + ' quer ver uma das suas cartas. Escolha qual mostrar:';
      const linha = el('div', 'cartas');
      eu.cards.forEach((c, i) => {
        if (c.revealed) return;
        const ce = cartaEl(c, true);
        ce.classList.add('clicavel');
        ce.onclick = () => socket.emit('inspecionar_escolher', i);
        linha.appendChild(ce);
      });
      painel.appendChild(linha);
    } else if (ins.step === 'decide' && ins.actor === meuId) {
      info.textContent = 'A carta de ' + nomeDe(s, ins.target) + ' é:';
      const linha = el('div', 'cartas');
      linha.appendChild(cartaEl({ char: s.inspectChar, revealed: false }, true));
      painel.appendChild(linha);
      const b1 = el('button', 'perigo', '🔄 Forçar troca por outra do baralho');
      b1.onclick = () => socket.emit('inspecionar_decidir', true);
      const b2 = el('button', 'neutro', 'Deixar a carta com ele');
      b2.onclick = () => socket.emit('inspecionar_decidir', false);
      painel.appendChild(b1);
      painel.appendChild(b2);
    } else if (ins.step === 'pick') {
      info.textContent = nomeDe(s, ins.target) + ' está escolhendo qual carta mostrar ao Inquisidor...';
    } else {
      info.textContent = nomeDe(s, ins.actor) + ' está decidindo se força a troca...';
    }
  } else if (s.phase === 'react') {
    info.textContent = descrever(s);
    if (s.myReact) {
      if (s.myReact.canChallenge) {
        const b = el('button', 'perigo', '⚔️ Contestar');
        b.onclick = () => socket.emit('contestar');
        painel.appendChild(b);
      }
      s.myReact.blockChars.forEach((ch) => {
        const b = el('button', '', '🛡️ Bloquear como ' + NOMES[ch]);
        b.onclick = () => socket.emit('bloquear', ch);
        painel.appendChild(b);
      });
      const p = el('button', 'neutro', 'Deixar passar');
      p.onclick = () => socket.emit('passar');
      painel.appendChild(p);
    } else {
      painel.appendChild(el('div', '', souEspectador ? 'Os jogadores estão decidindo...' : 'Aguardando os outros jogadores...'));
    }
  } else if (s.phase === 'turn') {
    if (s.turn === meuId && eu && eu.alive) {
      info.textContent = eu.coins >= 10 ? 'Você tem 10 moedas: Golpe de Estado é obrigatório!' : 'Sua vez! Escolha uma ação:';
      for (const [tipo, rotulo] of Object.entries(ACOES)) {
        const b = el('button', '', rotulo);
        b.disabled = (eu.coins >= 10 && tipo !== 'golpe') || eu.coins < (CUSTO[tipo] || 0);
        b.onclick = () => (COM_ALVO.includes(tipo) ? escolherAlvo(tipo, s, painel) : socket.emit('acao', { type: tipo }));
        painel.appendChild(b);
      }
    } else {
      info.textContent = 'Vez de ' + nomeDe(s, s.turn) + '...';
    }
  }

  // ----- histórico colorido -----
  const log = $('log');
  log.innerHTML = '';
  s.logs.forEach((l) => {
    const [cls, icone] = classificarLog(l);
    const linha = el('div', 'l-' + cls);
    linha.appendChild(el('span', 'l-ic', icone));
    linha.appendChild(document.createTextNode(l));
    log.appendChild(linha);
  });
  log.scrollTop = log.scrollHeight;

  // ----- sons e animações -----
  if (s.phase === 'over' && faseAnterior && faseAnterior !== 'over') {
    som('vitoria');
  } else {
    if (algumVirou) som('virar');
    if (mudancas.some((m) => m.dif > 0)) som('moeda');
    if (novas.some((l) => l.includes(' contesta '))) som('contesta');
  }
  animarMoedas(mudancas);
  animarCartasDoBaralho(s, novas);
  faseAnterior = s.phase;

  // ----- aviso de que é a sua vez -----
  const agir = precisaAgir(s);
  if (agir && !agiaAntes) {
    som('vez');
    if (document.hidden) piscar(true, s.phase === 'turn' ? '🔔 Sua vez!' : '🔔 Sua resposta!');
  }
  if (!agir) piscar(false);
  agiaAntes = agir;
}

// ================= escolhas de alvo e do Golpe de Estado =================
function botaoCancelar(painel) {
  const c = el('button', 'neutro', 'Cancelar');
  c.onclick = () => renderJogo(ultimo);
  painel.appendChild(c);
}

function escolherAlvo(tipo, s, painel) {
  painel.innerHTML = '';
  painel.appendChild(el('div', 'info', ACOES[tipo] + ' — escolha o alvo:'));
  s.players
    .filter((p) => p.alive && p.id !== meuId)
    .forEach((p) => {
      const b = el('button', '', p.name);
      b.onclick = () => {
        if (tipo === 'golpe') escolherPalpite(p, painel);
        else socket.emit('acao', { type: tipo, target: p.id });
      };
      painel.appendChild(b);
    });
  botaoCancelar(painel);
}

function escolherPalpite(alvo, painel) {
  painel.innerHTML = '';
  painel.appendChild(
    el('div', 'info', 'Que personagem você acha que ' + alvo.name + ' tem? Os 7 moedas são gastos de qualquer jeito.')
  );
  Object.keys(NOMES).forEach((ch) => {
    const b = el('button', '', NOMES[ch]);
    b.onclick = () => socket.emit('acao', { type: 'golpe', target: alvo.id, guess: ch });
    painel.appendChild(b);
  });
  botaoCancelar(painel);
}