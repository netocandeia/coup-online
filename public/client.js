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
const NOME_ACAO = {
  ajuda_externa: 'Ajuda Externa',
  taxas: 'Taxas',
  assassinar: 'Assassinar',
  extorquir: 'Extorquir',
  trocar: 'Trocar cartas',
  trocar_inq: 'Comprar 1 carta',
  examinar: 'Examinar carta',
};

// dados dos botões de ação: ícone, textos, custo/ganho, se precisa de alvo e o personagem
const ACAO_INFO = {
  renda: {
    icone: '🪙', nome: 'Renda', sub: 'Pega 1 moeda', ganho: '+1',
    efeito: 'Pega 1 moeda do tesouro. Ninguém pode bloquear nem contestar.',
  },
  ajuda_externa: {
    icone: '💰', nome: 'Ajuda Externa', sub: 'Pega 2 moedas', ganho: '+2',
    efeito: 'Pega 2 moedas. Qualquer jogador pode bloquear dizendo ter o Duque.',
  },
  golpe: {
    icone: '💥', nome: 'Golpe de Estado', sub: 'Elimina uma influência', custo: 7, alvo: true,
    efeito:
      'Paga 7 moedas, escolhe um jogador e tenta adivinhar um personagem dele. Acertou: ele perde uma carta desse personagem. Errou: ele revela uma carta e a troca por outra do baralho. Não pode ser bloqueado nem contestado.',
  },
  taxas: {
    char: 'duque', icone: '👑', nome: 'Taxas', sub: 'Diz ter o Duque', ganho: '+3',
    efeito: 'Pega 3 moedas. Você diz ter o Duque e pode ser contestado.',
  },
  assassinar: {
    char: 'assassino', icone: '🗡️', nome: 'Assassinar', sub: 'Diz ter o Assassino', custo: 3, alvo: true,
    efeito: 'Paga 3 moedas para eliminar 1 influência de um jogador. A Condessa pode bloquear. Você diz ter o Assassino.',
  },
  extorquir: {
    char: 'capitao', icone: '⚓', nome: 'Extorquir', sub: 'Diz ter o Capitão', ganho: '+2', alvo: true,
    efeito: 'Rouba 2 moedas de um jogador. O Capitão ou o Embaixador podem bloquear. Você diz ter o Capitão.',
  },
  trocar: {
    char: 'embaixador', icone: '🔄', nome: 'Trocar cartas', sub: 'Diz ter o Embaixador',
    efeito: 'Compra 2 cartas do baralho, escolhe quais manter e devolve o resto. Você diz ter o Embaixador.',
  },
  trocar_inq: {
    char: 'inquisidor', icone: '🃏', nome: 'Comprar 1 carta', sub: 'Diz ter o Inquisidor',
    efeito: 'Compra 1 carta do baralho e escolhe quais manter. Você diz ter o Inquisidor.',
  },
  examinar: {
    char: 'inquisidor', icone: '👁️', nome: 'Examinar carta', sub: 'Diz ter o Inquisidor', alvo: true,
    efeito: 'Olha 1 carta de um jogador e pode forçá-lo a trocá-la por outra do baralho. Você diz ter o Inquisidor.',
  },
};
const GRUPOS = [
  { titulo: 'Ações gerais', tipos: ['renda', 'ajuda_externa', 'golpe'] },
  { titulo: 'Ações de personagens', tipos: ['taxas', 'assassinar', 'extorquir', 'trocar', 'trocar_inq', 'examinar'] },
];

// temas da mesa (o anfitrião escolhe no lobby)
const TAPETES = [
  { id: 'vinho', nome: 'Vinho', cor: '#6a2034' },
  { id: 'verde', nome: 'Verde', cor: '#2f7a4f' },
  { id: 'azul', nome: 'Azul', cor: '#2c5aa0' },
  { id: 'roxo', nome: 'Roxo', cor: '#5b2f9a' },
];
const VERSOS = [
  { id: 'classico', nome: 'Clássico' },
  { id: 'ouro', nome: 'Ouro' },
  { id: 'esmeralda', nome: 'Esmeralda' },
  { id: 'safira', nome: 'Safira' },
];

const REACOES = ['😈', '🤔', '😱', '😂', '👏', '😡', '🤫', '👑'];
const AVATARES = ['👑', '🦊', '🐺', '🦉', '🐉', '🦁', '🐙', '🦅', '🐻', '🐸', '🐱', '🦄'];
const CORES = ['#c92a2a', '#e8590c', '#2f9e44', '#1c7ed6', '#7048e8', '#d6336c', '#0ca678', '#868e96'];
const REDUZIR_MOVIMENTO = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const TELA_PEQUENA = window.matchMedia ? window.matchMedia('(max-width: 700px)') : { matches: false };

const $ = (id) => document.getElementById(id);

function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
}

// ================= tema =================
let temaAtual = { tapete: 'vinho', verso: 'classico' };

function aplicarTema(t) {
  const novo = t || temaAtual;
  temaAtual = { tapete: novo.tapete || 'vinho', verso: novo.verso || 'classico' };
  document.body.dataset.tapete = temaAtual.tapete;
  document.body.dataset.verso = temaAtual.verso;
}
aplicarTema();

function renderTemaBox(souHost) {
  const tp = $('tema-tapetes');
  tp.innerHTML = '';
  TAPETES.forEach((t) => {
    const b = el('button', 'tema-op tapete-op' + (t.id === temaAtual.tapete ? ' sel' : ''));
    b.style.background = t.cor;
    b.title = t.nome;
    b.disabled = !souHost;
    b.onclick = () => socket.emit('tema', { tapete: t.id });
    tp.appendChild(b);
  });

  const tv = $('tema-versos');
  tv.innerHTML = '';
  VERSOS.forEach((v) => {
    const b = el('button', 'tema-op verso-op' + (v.id === temaAtual.verso ? ' sel' : ''));
    b.appendChild(el('span', 'verso-prev v-' + v.id));
    b.title = v.nome;
    b.disabled = !souHost;
    b.onclick = () => socket.emit('tema', { verso: v.id });
    tv.appendChild(b);
  });

  $('tema-aviso').textContent = souHost ? '' : '(só o anfitrião escolhe)';
}

// ================= avatar =================
let avatar = { emoji: lerLocal('coup_av_emoji') || AVATARES[0], cor: lerLocal('coup_av_cor') || CORES[0] };
if (!AVATARES.includes(avatar.emoji)) avatar.emoji = AVATARES[0];
if (!CORES.includes(avatar.cor)) avatar.cor = CORES[0];

function avatarEl(av, extra) {
  const a = av || { emoji: '🙂', cor: '#868e96' };
  const e = el('span', 'avatar' + (extra ? ' ' + extra : ''), a.emoji);
  e.style.background = a.cor;
  return e;
}

function montarSeletorAvatar() {
  $('av-preview').innerHTML = '';
  $('av-preview').appendChild(avatarEl(avatar, 'grande'));

  const em = $('av-emojis');
  em.innerHTML = '';
  AVATARES.forEach((emoji) => {
    const b = el('button', emoji === avatar.emoji ? 'sel' : '', emoji);
    b.onclick = () => {
      avatar.emoji = emoji;
      gravarLocal('coup_av_emoji', emoji);
      montarSeletorAvatar();
    };
    em.appendChild(b);
  });

  const co = $('av-cores');
  co.innerHTML = '';
  CORES.forEach((cor) => {
    const b = el('button', cor === avatar.cor ? 'sel' : '');
    b.style.background = cor;
    b.title = 'Cor';
    b.onclick = () => {
      avatar.cor = cor;
      gravarLocal('coup_av_cor', cor);
      montarSeletorAvatar();
    };
    co.appendChild(b);
  });
}
montarSeletorAvatar();

// ================= estado local =================
let ultimo = null; // último estado recebido (usado pelos botões de cancelar)
let salaAtual = null;
let moedasAnteriores = {};
let logSeqAnterior = null;
let faseAnterior = null;
let agiaAntes = false;
let chatMsgs = [];
let vitoriaFechada = false;
let confeteFeito = false;
let eventoVisto = null; // último evento (carta revelada etc.) já mostrado
const filaDestaque = [];
let mostrandoDestaque = false;
let anuncioChave = '';
let jogadoresEl = {}; // id do jogador -> elemento da mesa
let mesaChave = ''; // identifica quem está na mesa (para saber se precisa remontar)
let turnoAnterior = null;
let acaoEmCurso = null; // ação escolhida, ainda sem enviar: { tipo, etapa, alvo, palpite }
let autoPassar = lerLocal('coup_autopassar') === '1';
let autoPassouChave = '';
let acoesRecolhidas = false; // painel de ações recolhido (celular)

function resetarEstado() {
  moedasAnteriores = {};
  logSeqAnterior = null;
  faseAnterior = null;
  agiaAntes = false;
  vitoriaFechada = false;
  confeteFeito = false;
  eventoVisto = null;
  filaDestaque.length = 0;
  turnoAnterior = null;
  mesaChave = '';
  acaoEmCurso = null;
  autoPassouChave = '';
  acoesRecolhidas = false;
  $('vitoria').classList.add('hidden');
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
socket.on('connect_error', (e) => toast('Erro de conexão: ' + e.message));
socket.on('sem_sala', () => {
  resetarEstado();
  aplicarTema({ tapete: 'vinho', verso: 'classico' });
  mostrar('tela-inicio');
});
socket.on('sala_encerrada', () => {
  resetarEstado();
  aplicarTema({ tapete: 'vinho', verso: 'classico' });
  mostrar('tela-inicio');
  toast('A sala foi encerrada.');
});

// ================= carta de consulta =================
// No computador: clicar vira a carta. No celular: abre em tela cheia pelo botão 📖.
$('ref-carta').onclick = (e) => {
  if (!TELA_PEQUENA.matches) {
    $('ref-carta').classList.toggle('virada');
    return;
  }
  if (e.target.closest('.ref-inner')) $('ref-carta').classList.toggle('virada');
  else $('ref-carta').classList.remove('aberta'); // toque fora da carta fecha
};
$('btn-ref').onclick = () => $('ref-carta').classList.add('aberta');
$('ref-fechar').onclick = (e) => {
  e.stopPropagation();
  $('ref-carta').classList.remove('aberta');
};

// ================= como jogar =================
$('btn-ajuda').onclick = () => $('ajuda').classList.remove('hidden');
$('ajuda-fechar').onclick = () => $('ajuda').classList.add('hidden');
$('ajuda').onclick = (e) => { if (e.target === $('ajuda')) $('ajuda').classList.add('hidden'); };
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('ajuda').classList.add('hidden');
    $('ref-carta').classList.remove('aberta');
  }
});

// ================= link de convite =================
function salaDoLink() {
  try {
    const c = new URLSearchParams(location.search).get('sala');
    return c && /^[A-Za-z]{4}$/.test(c) ? c.toUpperCase() : null;
  } catch (e) {
    return null;
  }
}
const salaConvite = salaDoLink();
if (salaConvite) {
  $('codigo').value = salaConvite;
  $('convite-aviso').textContent =
    '🎟️ Você foi convidado para a sala ' + salaConvite + '! Escolha seu nome e avatar e clique em "Entrar na sala".';
  $('convite-aviso').classList.remove('hidden');
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
}

function linkDaSala(code) {
  return location.origin + '/?sala=' + code;
}

async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch (e) {
    try {
      const t = document.createElement('textarea');
      t.value = texto;
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      return ok;
    } catch (e2) {
      return false;
    }
  }
}

async function copiarLinkDaSala() {
  if (!salaAtual) return;
  const link = linkDaSala(salaAtual);
  const ok = await copiarTexto(link);
  toast(ok ? '🔗 Link copiado! Mande para seus amigos.' : 'Não deu para copiar. O link é: ' + link);
}
$('btn-copiar-link').onclick = copiarLinkDaSala;
$('btn-convidar').onclick = copiarLinkDaSala;

if (navigator.share) {
  $('btn-compartilhar').classList.remove('hidden');
  $('btn-compartilhar').onclick = () => {
    if (!salaAtual) return;
    navigator
      .share({ title: 'Coup Online', text: 'Vem jogar Coup comigo! Sala ' + salaAtual, url: linkDaSala(salaAtual) })
      .catch(() => {});
  };
}

// ================= passar automaticamente =================
const btnAuto = el('button', 'mini');
btnAuto.id = 'btn-autopassar';
btnAuto.title = 'Deixar passar automaticamente quando a ação não for com você (você não é o alvo)';
function atualizarBotaoAuto() {
  btnAuto.textContent = '⏭️ Passar auto: ' + (autoPassar ? 'ON' : 'OFF');
  btnAuto.classList.toggle('ligado', autoPassar);
}
btnAuto.onclick = () => {
  autoPassar = !autoPassar;
  gravarLocal('coup_autopassar', autoPassar ? '1' : '0');
  atualizarBotaoAuto();
  toast(autoPassar ? '⏭️ Passar automático LIGADO: você só responde quando a ação for contra você.' : '⏭️ Passar automático desligado.');
  if (ultimo) verificarAutoPasse(ultimo.jogo);
};
atualizarBotaoAuto();
$('btn-convidar').parentNode.insertBefore(btnAuto, $('btn-convidar'));

function chaveReacao(s) {
  const pd = s.pending;
  return pd ? [pd.actor, pd.type, pd.stage, s.logSeq].join('|') : '';
}

function verificarAutoPasse(s) {
  if (!autoPassar || souEspectador || !s.myReact || !s.pending) return;
  const pd = s.pending;
  if (pd.actor === meuId || pd.target === meuId) return; // a ação é com você: responda normalmente
  const chave = chaveReacao(s);
  if (autoPassouChave === chave) return;
  autoPassouChave = chave;
  setTimeout(() => {
    // só passa se a situação ainda for a mesma
    if (ultimo && chaveReacao(ultimo.jogo) === chave && ultimo.jogo.myReact) socket.emit('passar');
  }, 700);
}

// ================= início e lobby =================
$('nome').value = lerLocal('coup_nome') || '';
function nomeDigitado() {
  const n = $('nome').value.trim();
  gravarLocal('coup_nome', n);
  return n;
}
$('btn-criar').onclick = () => socket.emit('criar_sala', { nome: nomeDigitado(), avatar });
$('btn-entrar').onclick = () => socket.emit('entrar_sala', { code: $('codigo').value, nome: nomeDigitado(), avatar });
$('btn-iniciar').onclick = () => socket.emit('iniciar');
$('btn-tutorial').onclick = () => socket.emit('tutorial', { nome: nomeDigitado(), avatar });
$('btn-treino').onclick = () => socket.emit('treino', { nome: nomeDigitado(), avatar });
$('btn-bot-facil').onclick = () => socket.emit('bot_adicionar', 'facil');
$('btn-bot-esperto').onclick = () => socket.emit('bot_adicionar', 'esperto');
$('btn-sair-lobby').onclick = () => socket.emit('sair');
$('btn-sair').onclick = () => {
  if (souEspectador || confirm('Sair da partida? Você será eliminado.')) socket.emit('sair');
};

function renderPlacar(cont, placar, partidas) {
  cont.innerHTML = '';
  if (!partidas || !placar || !placar.length) return;
  cont.appendChild(el('div', 'placar-titulo', '🏅 Placar da sessão (' + partidas + ' partida' + (partidas > 1 ? 's' : '') + ')'));
  placar.forEach((x) => {
    const l = el('div', 'placar-linha');
    l.appendChild(avatarEl(x.avatar));
    l.appendChild(el('span', 'placar-nome', x.nome));
    l.appendChild(el('span', 'placar-vit', x.vitorias + ' 🏆'));
    cont.appendChild(l);
  });
}

// jogadores sentados ao redor da mesa do lobby (você sempre embaixo)
function renderAssentos(d) {
  const cont = $('lobby-assentos');
  cont.innerHTML = '';
  const total = Math.max(6, d.players.length);
  const meuIdx = Math.max(0, d.players.findIndex((p) => p.id === meuId));
  const ordem = d.players.slice(meuIdx).concat(d.players.slice(0, meuIdx));

  for (let k = 0; k < total; k++) {
    const p = ordem[k];
    const ang = Math.PI / 2 + (k * 2 * Math.PI) / total;
    const a = el('div', 'assento' + (p ? '' : ' vazio') + (p && p.id === meuId ? ' eu' : ''));
    a.style.left = 50 + 41 * Math.cos(ang) + '%';
    a.style.top = 50 + 40 * Math.sin(ang) + '%';
    if (p) {
      a.appendChild(avatarEl(p.avatar, 'medio'));
      if (p.bot && d.host === meuId) {
        const x = el('button', 'assento-x', '✖');
        x.title = 'Remover bot';
        x.onclick = () => socket.emit('bot_remover', p.id);
        a.appendChild(x);
      }
      a.appendChild(
        el(
          'div',
          'assento-nome',
          p.name + (p.id === d.host ? ' 👑' : '') + (p.online === false ? ' 📴' : '') + (p.id === meuId ? ' (você)' : '')
        )
      );
      if (p.bot) a.appendChild(el('div', 'assento-sub', p.nivel === 'esperto' ? 'bot esperto' : 'bot iniciante'));
    } else {
      a.appendChild(el('div', 'avatar-vago', '+'));
      a.appendChild(el('div', 'assento-nome', 'Vazio'));
    }
    cont.appendChild(a);
  }
}

socket.on('lobby', (d) => {
  salaAtual = d.code;
  meuId = d.meuId;
  souEspectador = false;
  chatMsgs = d.chat || [];
  resetarEstado();
  aplicarTema(d.tema);
  mostrar('tela-lobby');
  $('lobby-codigo').textContent = d.code;
  renderAssentos(d);
  const souHost = d.host === meuId;
  renderTemaBox(souHost);
  const lotado = d.players.length >= 10;
  $('bots-box').classList.toggle('hidden', !souHost);
  $('btn-bot-facil').disabled = lotado;
  $('btn-bot-esperto').disabled = lotado;
  renderPlacar($('lobby-placar'), d.placar, d.partidas);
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
  if (t.includes('desistiu')) return ['bloqueio', '🏳️'];
  if (t.includes('insiste!')) return ['contesta', '💪'];
  if (t.includes('Tempo esgotado')) return ['turno', '⏱️'];
  if (t.includes('inatividade')) return ['perda', '💤'];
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

// ================= cartas =================
// A carta é criada uma vez e depois só é atualizada (sem piscar).
function criarCartaMesa() {
  const e = el('div', 'carta');
  const img = el('img');
  img.draggable = false;
  img.onerror = () => e.classList.add('sem-img'); // sem imagem: mostra o nome do personagem
  img.onload = () => e.classList.remove('sem-img');
  e.appendChild(img);
  e.appendChild(el('span', 'carta-texto'));
  e.appendChild(el('span', 'nome-carta'));
  return e;
}

// Retorna true quando a carta acabou de virar para cima.
function atualizarCarta(e, c, minha) {
  const chave = (c.char || '?') + '|' + (c.revealed ? 1 : 0) + '|' + (minha ? 1 : 0);
  if (e.dataset.k === chave) return false;
  const antes = e.dataset.k ? e.dataset.k.split('|') : null;
  e.dataset.k = chave;

  const img = e.querySelector('img');
  const src = c.char ? 'img/' + c.char + '.png' : 'img/verso.png';
  if (img.getAttribute('src') !== src) {
    e.classList.remove('sem-img');
    img.setAttribute('src', src);
  }
  img.alt = c.char ? NOMES[c.char] : 'Carta oculta';
  e.style.background = c.char ? COR[c.char] : ''; // o verso usa o tema escolhido (CSS)
  e.classList.toggle('verso', !c.char);
  e.querySelector('.carta-texto').textContent = c.char ? NOMES[c.char] : '?';
  e.querySelector('.nome-carta').textContent = c.char ? NOMES[c.char] : '';
  e.classList.toggle('revelada', !!c.revealed);
  e.classList.toggle('minha', !!(minha && c.char));

  const virou = !!(antes && antes[1] === '0' && c.revealed);
  if (virou) {
    e.classList.remove('virando');
    void e.offsetWidth;
    e.classList.add('virando');
    setTimeout(() => e.classList.remove('virando'), 1800);
  }
  return virou;
}

// Carta avulsa (usada no painel de ações)
function cartaEl(c, minha) {
  const e = criarCartaMesa();
  atualizarCarta(e, c, minha);
  return e;
}

// ================= mesa: baralho, moedas e jogadores =================
function criarCentro() {
  const c = el('div', 'centro');
  const pilha = el('div', 'pilha-baralho');
  for (let i = 0; i < 6; i++) {
    const l = el('div', 'carta-pilha');
    l.style.setProperty('--i', i);
    pilha.appendChild(l);
  }
  c.appendChild(pilha);
  c.appendChild(el('div', 'centro-num', '0'));
  c.appendChild(el('div', 'centro-titulo', 'Baralho'));
  return c;
}

function atualizarCentro(qtd) {
  const c = document.querySelector('#mesa .centro');
  if (!c) return;
  const num = c.querySelector('.centro-num');
  if (num.textContent !== String(qtd)) {
    num.textContent = String(qtd);
    num.classList.remove('bump');
    void num.offsetWidth;
    num.classList.add('bump');
  }
  const camadas = Math.max(1, Math.min(6, Math.ceil(qtd / 2)));
  c.querySelectorAll('.carta-pilha').forEach((l, i) => {
    l.style.display = i < camadas ? '' : 'none';
  });
}

// cavalete: uma prateleira com 10 encaixes; cada moeda ocupa um encaixe
function criarMoedas() {
  const m = el('div', 'moedas cavalete');
  const grade = el('div', 'cav-grade');
  for (let f = 0; f < 2; f++) {
    const fila = el('div', 'cav-fila');
    for (let i = 0; i < 5; i++) fila.appendChild(el('span', 'slot'));
    grade.appendChild(fila);
  }
  m.appendChild(grade);
  m.appendChild(el('span', 'cav-num', '0'));
  return m;
}

function atualizarMoedas(box, n) {
  const area = box.querySelector('.cavalete');
  const num = area.querySelector('.cav-num');
  const txt = String(n);
  if (num.textContent !== txt) num.textContent = txt;

  const primeira = area.dataset.pronto !== '1';
  area.dataset.pronto = '1';
  area.querySelectorAll('.slot').forEach((slot, i) => {
    const deveEstarCheio = i < n;
    const estaCheio = slot.classList.contains('cheio');
    if (deveEstarCheio && !estaCheio) {
      slot.classList.add('cheio');
      if (!primeira) {
        slot.classList.add('nova');
        setTimeout(() => slot.classList.remove('nova'), 400);
      }
    } else if (!deveEstarCheio && estaCheio) {
      slot.classList.remove('cheio');
      if (!primeira) {
        slot.classList.add('some');
        setTimeout(() => slot.classList.remove('some'), 350);
      }
    }
  });
}

// Clique em um jogador na mesa (usado para escolher o alvo de uma ação)
function aoClicarJogador(id) {
  const a = acaoEmCurso;
  if (!a || a.etapa !== 'alvo' || !ultimo) return;
  const p = ultimo.jogo.players.find((x) => x.id === id);
  if (!p || !p.alive || id === meuId) return;
  escolheuAlvo(id);
}

// Monta a estrutura da mesa. Só roda quando muda quem está jogando.
// Os adversários ficam em um grupo e você em outro (no celular, cada grupo vai para um lado da tela).
function montarMesa(s, chave) {
  const mesa = $('mesa');
  mesa.innerHTML = '';
  jogadoresEl = {};
  mesa.appendChild(el('div', 'tapete'));
  mesa.appendChild(criarCentro());
  const fila = el('div', 'fila-oponentes');
  const minha = el('div', 'minha-area');
  mesa.appendChild(fila);
  mesa.appendChild(minha);

  const n = s.players.length;
  const meuIdx = Math.max(0, s.players.findIndex((p) => p.id === meuId));
  s.players.forEach((p, k) => {
    const rel = (k - meuIdx + n) % n; // você sempre fica embaixo
    const ang = Math.PI / 2 + (rel * 2 * Math.PI) / n;

    const box = el('div', 'jogador' + (p.alive ? '' : ' antigo'));
    box.dataset.id = p.id;
    box.style.left = 50 + 40 * Math.cos(ang) + '%';
    box.style.top = 50 + 34 * Math.sin(ang) + '%';
    box.onclick = () => aoClicarJogador(p.id);

    box.appendChild(el('div', 'selo-vez', 'VEZ'));
    const linhaNome = el('div', 'nome');
    linhaNome.appendChild(avatarEl(p.avatar));
    linhaNome.appendChild(el('span', 'nome-txt'));
    box.appendChild(linhaNome);
    box.appendChild(criarMoedas());
    box.appendChild(el('div', 'resp-slot'));
    const cartas = el('div', 'cartas');
    p.cards.forEach(() => cartas.appendChild(criarCartaMesa()));
    box.appendChild(cartas);
    box.appendChild(el('div', 'carimbo-exilado', 'EXILADO'));

    (p.id === meuId ? minha : fila).appendChild(box);
    jogadoresEl[p.id] = box;
  });
  mesaChave = chave;
}

// Atualiza só o que mudou. Retorna true se alguma carta acabou de virar.
function atualizarMesa(s) {
  const chave = meuId + '|' + s.players.map((p) => p.id).join(',');
  if (chave !== mesaChave) montarMesa(s, chave);

  atualizarCentro(s.deckCount);
  const aguardados = s.aguardando || (s.timer ? s.timer.ids : []);
  let algumVirou = false;

  s.players.forEach((p) => {
    const box = jogadoresEl[p.id];
    if (!box) return;

    box.classList.toggle('vez', p.id === s.turn && s.phase !== 'over' && p.alive);
    box.classList.toggle('morto', !p.alive);
    if (p.alive) box.classList.remove('antigo');
    box.classList.toggle('eu', p.id === meuId);
    box.classList.toggle('offline', p.online === false && p.alive);

    const nome = p.name + (p.id === meuId ? ' (você)' : '') + (p.online === false && p.alive ? ' 📴' : '');
    const nomeEl = box.querySelector('.nome-txt');
    if (nomeEl.textContent !== nome) nomeEl.textContent = nome;

    atualizarMoedas(box, p.coins);

    // quem já respondeu e de quem o jogo espera
    let selo = null;
    if (p.alive && s.phase === 'react' && s.reacao && s.reacao.passed.includes(p.id)) selo = ['ok', '✔ passou'];
    else if (p.alive && s.phase !== 'turn' && s.phase !== 'over' && aguardados.includes(p.id))
      selo = ['espera', s.phase === 'react' ? '⏳ pensando' : '⏳ decidindo'];
    const slot = box.querySelector('.resp-slot');
    const clsSlot = selo ? 'resp-slot selo-resp ' + selo[0] : 'resp-slot';
    if (slot.className !== clsSlot) slot.className = clsSlot;
    const txtSlot = selo ? selo[1] : '';
    if (slot.textContent !== txtSlot) slot.textContent = txtSlot;

    box.querySelectorAll('.carta').forEach((ce, i) => {
      if (p.cards[i] && atualizarCarta(ce, p.cards[i], p.id === meuId)) algumVirou = true;
    });
  });
  return algumVirou;
}

// Destaca na mesa quem pode ser alvo (ou o alvo já escolhido)
function marcarAlvos(s) {
  const a = acaoEmCurso;
  s.players.forEach((p) => {
    const box = jogadoresEl[p.id];
    if (!box) return;
    const valido = !!a && p.alive && p.id !== meuId;
    const escolhendo = !!a && a.etapa === 'alvo';
    box.classList.toggle('alvo-possivel', escolhendo && valido);
    box.classList.toggle('alvo-escolhido', !!a && !escolhendo && a.alvo === p.id);
    box.classList.toggle('alvo-fora', !!a && !(escolhendo ? valido : a.alvo === p.id));
  });
}

// ================= animações =================
function centroDe(e) {
  let r = e.getBoundingClientRect();
  if (!r.width && !r.height) r = $('mesa').getBoundingClientRect(); // elemento escondido
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// Voa de um elemento a outro, em arco.
// Voa de um elemento a outro, em arco.
function voar(origem, destino, cls, opcoes) {
  if (REDUZIR_MOVIMENTO || !origem || !destino) return;
  const o = opcoes || {};
  const alt = o.alt === undefined ? 60 : o.alt;
  const dur = o.dur || 800;
  const giro = o.giro === undefined ? 360 : o.giro;
  const a = centroDe(origem);
  const b = centroDe(destino);
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  const f = el('div', 'voando ' + cls, o.texto || '');
  f.style.left = a.x + 'px';
  f.style.top = a.y + 'px';
  document.body.appendChild(f);

  const anim = f.animate(
    [
      { transform: 'translate(0px, 0px) scale(1) rotate(0deg)' },
      { transform: 'translate(' + dx / 2 + 'px, ' + (dy / 2 - alt) + 'px) scale(1.2) rotate(' + giro / 2 + 'deg)', offset: 0.5 },
      { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(.85) rotate(' + giro + 'deg)' },
    ],
    { duration: dur, easing: 'ease-in-out', fill: 'forwards' }
  );
  anim.onfinish = () => f.remove();
  setTimeout(() => f.remove(), dur + 400); // garantia
}

function noJogador(id) {
  return document.querySelector('#mesa .jogador[data-id="' + id + '"]');
}

function animarMoedas(mudancas) {
  const centro = document.querySelector('#mesa .centro');
  const ganhos = mudancas.filter((m) => m.dif > 0);
  const perdas = mudancas.filter((m) => m.dif < 0);
  const lanca = (de, para, qtd) => {
    for (let i = 0; i < Math.min(qtd, 5); i++) {
      setTimeout(
        () => voar(de, para, 'moeda-voando', { alt: 40 + Math.random() * 40, dur: 750 + Math.random() * 200 }),
        i * 110
      );
    }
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
      for (let i = 0; i < qtd; i++) {
        setTimeout(() => voar(centro, noJogador(p.id), 'carta-voando', { alt: 40, dur: 700, giro: 0 }), i * 150);
      }
    });
  });
}

// Um brilho viaja do jogador anterior até o da vez
function animarTurno(s) {
  if (s.phase === 'over') {
    turnoAnterior = null;
    return;
  }
  const atual = s.turn;
  if (turnoAnterior && turnoAnterior !== atual) {
    const de = noJogador(turnoAnterior);
    const para = noJogador(atual);
    voar(de, para, 'brilho-voando', { alt: 30, dur: 650, giro: 0 });
    if (para && !REDUZIR_MOVIMENTO) {
      setTimeout(() => {
        para.classList.remove('chegou');
        void para.offsetWidth;
        para.classList.add('chegou');
        setTimeout(() => para.classList.remove('chegou'), 1000);
      }, 550);
    }
  }
  turnoAnterior = atual;
}

// ================= cronômetro =================
let prazoLocal = null; // momento, no relógio deste aparelho, em que o tempo acaba
let totalCron = 90000;
let cronIds = [];
let cronNome = '';

function formatarTempo(ms) {
  const seg = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(seg / 60) + ':' + String(seg % 60).padStart(2, '0');
}

function tickCronometro() {
  const box = $('cronometro');
  if (prazoLocal === null) {
    box.classList.add('hidden');
    return;
  }
  const resta = prazoLocal - Date.now();
  box.classList.remove('hidden');
  $('cron-barra').style.width = Math.max(0, Math.min(100, (resta / totalCron) * 100)) + '%';
  box.classList.toggle('urgente', resta <= 20000);
  const souEu = cronIds.includes(meuId);
  $('cron-texto').textContent =
    '⏱ ' + formatarTempo(resta) + (souEu ? ' — sua jogada!' : ' — aguardando ' + cronNome);
}
setInterval(tickCronometro, 250);

function atualizarCronometro(s, recebidoEm) {
  if (!s.timer) {
    prazoLocal = null;
    tickCronometro();
    return;
  }
  prazoLocal = recebidoEm + s.timer.restante;
  totalCron = s.timer.total;
  cronIds = s.timer.ids;
  cronNome = s.timer.ids.map((id) => nomeDe(s, id)).join(', ');
  tickCronometro();
}

// ================= carta revelada em destaque =================
function textosDoEvento(e) {
  const c = NOMES[e.char] || '?';
  if (e.tipo === 'prova') return [e.nome + ' revelou ' + c + '!', 'Tinha mesmo. A carta volta ao baralho e ele compra outra.'];
  if (e.tipo === 'blefe') return [e.nome + ' estava blefando!', 'Não tinha ' + c + '.'];
  if (e.tipo === 'perde') return [e.nome + ' perdeu ' + c, 'Essa influência está fora do jogo.'];
  return [e.nome + ' revelou ' + c, 'e trocou a carta por outra do baralho.'];
}

function mostrarProximoDestaque() {
  if (mostrandoDestaque) return;
  const e = filaDestaque.shift();
  if (!e) return;
  mostrandoDestaque = true;

  const box = $('destaque');
  box.innerHTML = '';
  box.className = 'destaque ' + e.tipo;

  const carta = el('div', 'carta-grande');
  const img = el('img');
  img.src = 'img/' + e.char + '.png';
  img.alt = NOMES[e.char] || '';
  img.onerror = () => {
    img.remove();
    carta.appendChild(document.createTextNode(NOMES[e.char] || '?'));
    carta.style.background = COR[e.char] || '#3b3f55';
  };
  carta.appendChild(img);
  if (e.tipo === 'blefe') carta.appendChild(el('div', 'carimbo', 'BLEFE!'));
  box.appendChild(carta);

  const [t1, t2] = textosDoEvento(e);
  box.appendChild(el('div', 'dest-titulo', t1));
  box.appendChild(el('div', 'dest-sub', t2));

  $('mesa-area').classList.add('revelando');
  void box.offsetWidth; // reinicia a animação
  box.classList.add('ativo');
  if (e.tipo === 'blefe') som('contesta');
  else if (e.tipo === 'prova') som('virar');

  setTimeout(() => {
    box.classList.remove('ativo');
    $('mesa-area').classList.remove('revelando');
    mostrandoDestaque = false;
    setTimeout(mostrarProximoDestaque, 250);
  }, 2800);
}

// ================= linhas de luz e ícones entre os jogadores =================
const SVG_NS = 'http://www.w3.org/2000/svg';
let svgLinhas = null;

function garantirSvg() {
  if (svgLinhas) return svgLinhas;
  svgLinhas = document.createElementNS(SVG_NS, 'svg');
  svgLinhas.setAttribute('id', 'linhas');
  svgLinhas.innerHTML =
    '<defs>' +
    '<marker id="seta-luz" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#ffe066"/></marker>' +
    '<marker id="seta-vermelha" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#ff6b6b"/></marker>' +
    '</defs>';
  document.body.appendChild(svgLinhas);
  return svgLinhas;
}

// Uma seta que se desenha de um jogador até o outro e some depois de um tempo
function linhaEntre(deId, paraId, cor, duracao, rotulo) {
  if (REDUZIR_MOVIMENTO) return;
  const de = noJogador(deId);
  const para = noJogador(paraId);
  if (!de || !para || de === para) return;
  const a = centroDe(de);
  const b = centroDe(para);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 10) return;

  const ux = dx / dist;
  const uy = dy / dist;
  const margem = Math.min(46, dist / 3); // a seta começa e termina fora das caixas
  const x1 = a.x + ux * margem;
  const y1 = a.y + uy * margem;
  const x2 = b.x - ux * margem;
  const y2 = b.y - uy * margem;
  const cx = (x1 + x2) / 2 - uy * dist * 0.12; // uma curva suave
  const cy = (y1 + y2) / 2 + ux * dist * 0.12;

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M' + x1 + ',' + y1 + ' Q' + cx + ',' + cy + ' ' + x2 + ',' + y2);
  path.setAttribute('class', 'linha ' + cor);
  path.setAttribute('marker-end', cor === 'vermelha' ? 'url(#seta-vermelha)' : 'url(#seta-luz)');
  garantirSvg().appendChild(path);

  const len = path.getTotalLength();
  path.style.strokeDasharray = len;
  path.style.strokeDashoffset = len;
  path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 450, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => path.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }), Math.max(0, duracao - 500));
  setTimeout(() => path.remove(), duracao);

  if (rotulo) {
    const r = el('div', 'rotulo-linha', rotulo);
    r.style.left = 0.25 * x1 + 0.5 * cx + 0.25 * x2 + 'px';
    r.style.top = 0.25 * y1 + 0.5 * cy + 0.25 * y2 + 'px';
    document.body.appendChild(r);
    setTimeout(() => r.remove(), duracao);
  }
}

// um clarão e um ícone que estoura no jogador atingido
function impacto(id, icone) {
  if (REDUZIR_MOVIMENTO) return;
  const box = noJogador(id);
  if (!box) return;
  box.classList.add('impacto');
  setTimeout(() => box.classList.remove('impacto'), 700);
  const r = centroDe(box);
  const b = el('div', 'efeito-boom', icone);
  b.style.left = r.x + 'px';
  b.style.top = r.y + 'px';
  document.body.appendChild(b);
  setTimeout(() => b.remove(), 800);
}

const EFEITOS_ACAO = {
  assassinar: { icone: '🗡️', alt: 50, dur: 750, giro: 720 }, // adaga girando
  extorquir: { icone: '💰', alt: 70, dur: 800, giro: 0 }, // bolsa de moedas
  golpe: { icone: '⚡', alt: 0, dur: 450, giro: 0 }, // raio, reto e rápido
};

function efeitoDeAcao(e) {
  const cfg = EFEITOS_ACAO[e.acao];
  if (!cfg || !e.de || !e.para) return;
  linhaEntre(e.de, e.para, 'luz', 2200);
  voar(noJogador(e.de), noJogador(e.para), 'icone-voando', { texto: cfg.icone, alt: cfg.alt, dur: cfg.dur, giro: cfg.giro });
  setTimeout(() => impacto(e.para, cfg.icone), cfg.dur);
}

function efeitoDeContestacao(e) {
  linhaEntre(e.de, e.para, 'vermelha', 2600, '⚔️');
}

function processarEventos(s) {
  const lista = s.eventos || [];
  const seq = s.eventoSeq || 0;
  if (eventoVisto === null) {
    eventoVisto = seq; // primeira vez: não reexibe o que já aconteceu
    return;
  }
  if (seq < eventoVisto) eventoVisto = 0; // começou outra partida (revanche)
  lista
    .filter((e) => e.seq > eventoVisto)
    .forEach((e) => {
      if (e.tipo === 'acao') efeitoDeAcao(e);
      else if (e.tipo === 'contesta') efeitoDeContestacao(e);
      else filaDestaque.push(e); // carta revelada, blefe, perda de influência, troca
    });
  eventoVisto = seq;
  mostrarProximoDestaque();
}

// ================= anúncio da ação no centro da mesa =================
function atualizarAnuncio(s) {
  const box = $('anuncio');
  const pd = s.pending;
  if (!pd || !['react', 'exchange', 'inspect'].includes(s.phase)) {
    anuncioChave = '';
    box.className = 'anuncio hidden';
    box.innerHTML = '';
    return;
  }

  const rodada2 = (pd.rodada || 1) === 2;
  let char = null;
  let t1;
  let t2;
  let t3 = '';

  if (s.phase === 'react' && pd.stage === 'defend') {
    const emBloqueio = pd.disputa.stage === 'blockchallenge';
    const reclamante = emBloqueio ? pd.blocker : pd.actor;
    char = emBloqueio ? pd.blockChar : pd.char;
    t1 = nomeDe(s, pd.disputa.contestador) + ' contesta ' + nomeDe(s, reclamante) + '!';
    t2 = nomeDe(s, reclamante) + ' vai insistir ou desistir?';
    t3 = 'Ninguém revela carta ainda.';
  } else if (s.phase === 'react' && pd.stage === 'blockchallenge') {
    char = pd.blockChar;
    t1 = nomeDe(s, pd.blocker) + ' bloqueia';
    t2 = 'dizendo ter ' + NOMES[pd.blockChar];
    t3 = rodada2 ? 'Insistiu! Alguém contesta de novo?' : 'Alguém quer contestar o bloqueio?';
  } else {
    char = pd.char;
    t1 = nomeDe(s, pd.actor) + ' usa ' + (NOME_ACAO[pd.type] || pd.type);
    if (pd.target) t1 += ' em ' + nomeDe(s, pd.target);
    t2 = pd.char ? 'diz ter ' + NOMES[pd.char] : 'Pode ser bloqueada por quem disser ter o Duque';
    if (s.phase === 'react') {
      if (pd.stage === 'challenge') t3 = rodada2 ? 'Insistiu! Alguém contesta de novo?' : 'Alguém quer contestar?';
      else t3 = 'Alguém quer bloquear?';
    } else if (s.phase === 'exchange') t3 = 'Escolhendo as cartas...';
    else t3 = 'Examinando uma carta...';
  }

  const chave = [t1, t2, t3, char].join('|');
  if (chave === anuncioChave) return;
  anuncioChave = chave;

  box.innerHTML = '';
  box.className = 'anuncio';
  const carta = el('div', 'anuncio-carta');
  if (char) {
    const img = el('img');
    img.src = 'img/' + char + '.png';
    img.alt = NOMES[char];
    img.onerror = () => {
      img.remove();
      carta.appendChild(document.createTextNode(NOMES[char]));
      carta.style.background = COR[char];
    };
    carta.appendChild(img);
  } else {
    carta.textContent = '🪙';
  }
  box.appendChild(carta);

  const txt = el('div', 'anuncio-texto');
  txt.appendChild(el('div', 'anuncio-t1', t1));
  txt.appendChild(el('div', 'anuncio-t2', t2));
  if (t3) txt.appendChild(el('div', 'anuncio-t3', t3));
  box.appendChild(txt);

  void box.offsetWidth;
  box.classList.add('entra');
}

// ================= tela de vitória =================
function lancarConfete() {
  const box = $('confete');
  box.innerHTML = '';
  const cores = ['#f1d77a', '#d4af37', '#c92a2a', '#7048e8', '#2f9e44', '#1c7ed6', '#f4eadb'];
  for (let i = 0; i < 90; i++) {
    const p = el('div', 'confete-peca');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = cores[i % cores.length];
    p.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
    p.style.animationDelay = Math.random() * 1.2 + 's';
    box.appendChild(p);
  }
  setTimeout(() => (box.innerHTML = ''), 7500);
}

function botoesFimDeJogo(d, alvo, comFechar) {
  if (comFechar) {
    const f = el('button', 'neutro', 'Fechar');
    f.onclick = () => {
      vitoriaFechada = true;
      renderJogo(ultimo);
    };
    alvo.appendChild(f);
  }
  if (d.host === meuId) {
    const r = el('button', '', '🔁 Revanche');
    r.onclick = () => socket.emit('revanche');
    const l = el('button', 'neutro', 'Voltar ao lobby');
    l.onclick = () => socket.emit('reiniciar');
    alvo.appendChild(r);
    alvo.appendChild(l);
  } else {
    alvo.appendChild(el('div', '', 'Aguardando o anfitrião...'));
  }
}

function renderVitoria(d, s) {
  const r = s.resumo;
  const c = $('vitoria-conteudo');
  c.innerHTML = '';
  const venc = r && r.ranking[0];
  const pv = venc ? s.players.find((p) => p.id === venc.id) : null;

  c.appendChild(el('div', 'vit-coroa', '👑'));
  c.appendChild(el('div', 'vit-titulo', 'Vencedor'));
  if (pv) {
    const av = el('div');
    av.appendChild(avatarEl(pv.avatar, 'grande'));
    c.appendChild(av);
  }
  c.appendChild(el('div', 'vit-nome', venc ? venc.name : s.winner));

  if (r) {
    c.appendChild(el('div', 'vit-sub', 'Classificação'));
    const ol = el('ul', 'vit-rank');
    r.ranking.forEach((o, i) => {
      const li = el('li');
      li.appendChild(el('span', 'vit-pos', i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1 + 'º'));
      const jp = s.players.find((p) => p.id === o.id);
      li.appendChild(avatarEl(jp ? jp.avatar : null));
      li.appendChild(el('span', '', o.name));
      if (o.saiu) li.appendChild(el('span', 'vit-obs', ' (saiu da partida)'));
      ol.appendChild(li);
    });
    c.appendChild(ol);

    c.appendChild(el('div', 'vit-sub', 'Contestações'));
    const t = el('table', 'vit-tabela');
    const cab = el('tr');
    ['Jogador', 'Feitas', 'Certas'].forEach((h) => cab.appendChild(el('th', '', h)));
    t.appendChild(cab);
    r.stats.forEach((x) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', x.name));
      tr.appendChild(el('td', '', String(x.contestacoes)));
      tr.appendChild(el('td', '', String(x.acertos)));
      t.appendChild(tr);
    });
    c.appendChild(t);
  }

  const pl = el('div', 'placar');
  renderPlacar(pl, d.placar, d.partidas);
  c.appendChild(pl);

  const b = $('vitoria-botoes');
  b.innerHTML = '';
  botoesFimDeJogo(d, b, true);
}

// ================= dica ao tocar e segurar =================
let dicaEl = null;

function mostrarDica(alvo, texto) {
  if (!dicaEl) {
    dicaEl = el('div');
    dicaEl.id = 'dica';
    document.body.appendChild(dicaEl);
  }
  dicaEl.textContent = texto;
  dicaEl.classList.add('ativa');
  const largura = Math.min(300, window.innerWidth - 20);
  dicaEl.style.width = largura + 'px';
  const r = alvo.getBoundingClientRect();
  let left = r.left + r.width / 2 - largura / 2;
  left = Math.max(10, Math.min(left, window.innerWidth - largura - 10));
  dicaEl.style.left = left + 'px';
  const h = dicaEl.offsetHeight;
  let top = r.top - h - 10;
  if (top < 10) top = r.bottom + 10;
  dicaEl.style.top = top + 'px';
}

function esconderDica() {
  if (dicaEl) dicaEl.classList.remove('ativa');
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest || !e.target.closest('.acao-btn')) esconderDica();
});

function adicionarDica(btn, texto) {
  btn.title = texto; // no computador, aparece ao passar o mouse
  let timer = null;
  btn.addEventListener('pointerdown', () => {
    btn._longo = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      btn._longo = true;
      mostrarDica(btn, texto);
    }, 450);
  });
  btn.addEventListener('pointerup', () => {
    clearTimeout(timer);
    if (btn._longo) setTimeout(esconderDica, 2200);
  });
  btn.addEventListener('pointerleave', () => clearTimeout(timer));
  btn.addEventListener('pointercancel', () => clearTimeout(timer));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ================= ações do turno =================
function enviarAcao(payload) {
  acaoEmCurso = null;
  $('acoes').querySelectorAll('button').forEach((b) => {
    b.disabled = true;
    b.classList.add('enviando');
  });
  socket.emit('acao', payload);
}

function emitirAcaoEscolhida() {
  const a = acaoEmCurso;
  if (!a) return;
  const payload = { type: a.tipo };
  if (a.alvo) payload.target = a.alvo;
  if (a.palpite) payload.guess = a.palpite;
  enviarAcao(payload);
}

function escolheuAlvo(id) {
  const a = acaoEmCurso;
  if (!a) return;
  a.alvo = id;
  if (a.tipo === 'golpe') a.etapa = 'palpite';
  else if (a.tipo === 'assassinar') a.etapa = 'confirmar';
  else {
    emitirAcaoEscolhida(); // Extorquir e Examinar saem direto
    return;
  }
  if (ultimo) renderJogo(ultimo);
}

function botaoDeAcao(tipo, eu) {
  const def = ACAO_INFO[tipo];
  const tut = tutorAtual();
  const custo = def.custo || 0;
  let motivo = '';
  if (eu.coins >= 10 && tipo !== 'golpe') motivo = 'Com 10 moedas o Golpe é obrigatório';
  else if (eu.coins < custo) motivo = 'Faltam ' + (custo - eu.coins) + (custo - eu.coins > 1 ? ' moedas' : ' moeda');
  else if (tut && !tut.permitido.acoes.includes(tipo)) motivo = 'Siga a dica do professor';

  const b = el(
    'button',
    'acao-btn' + (motivo ? ' bloqueado' : '') + (tipo === 'golpe' && eu.coins >= 10 ? ' obrigatorio' : '')
  );
  b.style.setProperty('--cor', def.char ? COR[def.char] : '#d4af37');
  if (motivo) b.setAttribute('aria-disabled', 'true');
  else if (tut) b.classList.add('tutor-destaque');

  b.appendChild(el('span', 'acao-ic', def.icone));
  const corpo = el('span', 'acao-corpo');
  corpo.appendChild(el('span', 'acao-nome', def.nome));
  corpo.appendChild(el('span', 'acao-sub', motivo || def.sub));
  b.appendChild(corpo);
  if (custo) b.appendChild(el('span', 'acao-badge custo', '-' + custo + ' 🪙'));
  else if (def.ganho) b.appendChild(el('span', 'acao-badge ganho', def.ganho + ' 🪙'));

  adicionarDica(b, def.efeito);
  b.onclick = () => {
    if (b._longo) {
      b._longo = false; // era um toque longo (dica), não um clique
      return;
    }
    esconderDica();
    if (motivo) {
      toast(motivo);
      return;
    }
    if (def.alvo) {
      acaoEmCurso = { tipo, etapa: 'alvo', alvo: null, palpite: null };
      if (ultimo) renderJogo(ultimo);
    } else {
      enviarAcao({ type: tipo });
    }
  };
  return b;
}

function painelDeAcoes(s, eu, painel, info) {
  info.textContent =
    eu.coins >= 10 ? 'Você tem 10 moedas: o Golpe de Estado é obrigatório!' : 'Sua vez! Escolha uma ação:';
  GRUPOS.forEach((g) => {
    painel.appendChild(el('div', 'acoes-grupo-titulo', g.titulo));
    const grade = el('div', 'acoes-grade');
    g.tipos.forEach((tipo) => grade.appendChild(botaoDeAcao(tipo, eu)));
    painel.appendChild(grade);
  });
}

function painelAcaoEmCurso(s, painel, info) {
  const a = acaoEmCurso;
  const def = ACAO_INFO[a.tipo];
  const tut = tutorAtual();

  if (a.etapa === 'alvo') {
    info.textContent = def.nome + ': ' + (TELA_PEQUENA.matches ? 'toque no jogador alvo' : 'clique no jogador alvo na mesa');
    const lista = el('div', 'alvo-lista');
    s.players
      .filter((p) => p.alive && p.id !== meuId)
      .forEach((p) => {
        const b = el('button', 'alvo-btn');
        b.appendChild(avatarEl(p.avatar));
        b.appendChild(document.createTextNode(' ' + p.name));
        b.onclick = () => escolheuAlvo(p.id);
        lista.appendChild(b);
      });
    painel.appendChild(lista);
  } else if (a.etapa === 'palpite') {
    info.textContent = 'Que personagem você acha que ' + nomeDe(s, a.alvo) + ' tem?';
    const grade = el('div', 'palpite-grade');
    Object.keys(NOMES).forEach((ch) => {
      const liberado = !tut || tut.permitido.palpites.includes(ch);
      const b = el('button', 'palpite-btn' + (tut ? (liberado ? ' tutor-destaque' : ' bloqueado-tutor') : ''));
      b.style.setProperty('--cor', COR[ch]);
      const mini = el('span', 'palpite-carta');
      const img = el('img');
      img.src = 'img/' + ch + '.png';
      img.alt = '';
      img.onerror = () => img.remove();
      mini.appendChild(img);
      b.appendChild(mini);
      b.appendChild(el('span', '', NOMES[ch]));
      b.onclick = () => {
        if (!liberado) {
          toast('🎓 Siga a dica do professor para continuar.');
          return;
        }
        a.palpite = ch;
        a.etapa = 'confirmar';
        if (ultimo) renderJogo(ultimo);
      };
      grade.appendChild(b);
    });
    painel.appendChild(grade);
  } else {
    const alvoNome = nomeDe(s, a.alvo);
    info.textContent =
      a.tipo === 'golpe'
        ? 'Golpe de Estado em ' + alvoNome + ', apostando que ele tem ' + NOMES[a.palpite] + '? Custa 7 moedas, gastas mesmo se você errar.'
        : 'Assassinar ' + alvoNome + '? Custa 3 moedas, que são gastas mesmo se a ação for contestada ou bloqueada.';
    const ok = el('button', 'perigo', '✅ Confirmar');
    ok.onclick = () => {
      ok.disabled = true;
      emitirAcaoEscolhida();
    };
    painel.appendChild(ok);
  }

  const cancelar = el('button', 'neutro', '↩️ Cancelar');
  cancelar.onclick = () => {
    acaoEmCurso = null;
    if (ultimo) renderJogo(ultimo);
  };
  painel.appendChild(cancelar);
}

// ================= tutorial =================
function tutorAtual() {
  return ultimo && ultimo.tutorial ? ultimo.tutor : null;
}

// o balão do professor, com a barrinha de progresso
function criarTutor(t) {
  const box = el('div', 'tutor' + (t.passo >= 5 ? ' fim' : ''));
  const topo = el('div', 'tutor-topo');
  topo.appendChild(el('span', 'tutor-avatar', '🎓'));
  topo.appendChild(el('span', 'tutor-titulo', t.titulo));
  box.appendChild(topo);

  const pontos = el('div', 'tutor-pontos');
  for (let i = 0; i < t.total; i++) {
    pontos.appendChild(el('span', 'ponto' + (i < t.passo ? ' feito' : i === t.passo ? ' atual' : '')));
  }
  box.appendChild(pontos);
  box.appendChild(el('p', 'tutor-texto', t.texto));

  if (t.passo >= 5) {
    const linha = el('div', 'tutor-botoes');
    const b1 = el('button', '', '🤖 Jogar contra bots');
    b1.onclick = () => socket.emit('treino', { nome: nomeDigitado(), avatar });
    const b2 = el('button', 'neutro', '🔁 Repetir tutorial');
    b2.onclick = () => socket.emit('tutorial_reiniciar');
    const b3 = el('button', 'neutro', '🚪 Sair');
    b3.onclick = () => socket.emit('sair');
    linha.appendChild(b1);
    linha.appendChild(b2);
    linha.appendChild(b3);
    box.appendChild(linha);
  }
  return box;
}

// Contestar / bloquear / deixar passar (no tutorial só o botão certo funciona)
function botoesDeReacao(s, painel, tut) {
  const botao = (rotulo, cls, liberado, aoClicar) => {
    const b = el('button', cls);
    b.textContent = rotulo;
    if (tut) b.classList.add(liberado ? 'tutor-destaque' : 'bloqueado-tutor');
    b.onclick = () => {
      if (tut && !liberado) {
        toast('🎓 Siga a dica do professor para continuar.');
        return;
      }
      aoClicar();
    };
    painel.appendChild(b);
  };
  const r = s.myReact;

  // fui contestado: insisto ou desisto?
  if (r.defender) {
    painel.appendChild(
      el(
        'div',
        'explica-defesa',
        'Insistir: os outros jogadores podem contestar de novo e a carta será verificada. ' +
          'Desistir: a ação é cancelada e ninguém perde influência.'
      )
    );
    botao('💪 Insistir', '', true, () => socket.emit('insistir'));
    botao('🏳️ Desistir', 'neutro', true, () => socket.emit('desistir'));
    return;
  }

  if (r.canChallenge) {
    botao(
      r.rodada === 2 ? '⚔️ Contestar de novo' : '⚔️ Contestar',
      'perigo',
      !tut || tut.permitido.reacoes.includes('contestar'),
      () => socket.emit('contestar')
    );
  }
  r.blockChars.forEach((ch) => {
    botao('🛡️ Bloquear como ' + NOMES[ch], '', !tut || tut.permitido.bloqueios.includes(ch), () => socket.emit('bloquear', ch));
  });
  botao('Deixar passar', 'neutro', !tut || tut.permitido.reacoes.includes('passar'), () => socket.emit('passar'));
}

// ================= jogo =================
socket.on('state', (d) => {
  d.recebidoEm = Date.now();
  renderJogo(d);
});

function nomeDe(s, id) {
  const p = s.players.find((x) => x.id === id);
  return p ? p.name : '?';
}

function descrever(s) {
  const pd = s.pending;
  if (!pd) return '';
  if (pd.stage === 'defend') {
    const emBloqueio = pd.disputa.stage === 'blockchallenge';
    const reclamante = nomeDe(s, emBloqueio ? pd.blocker : pd.actor);
    return nomeDe(s, pd.disputa.contestador) + ' contestou ' + reclamante + '. ' + reclamante + ' decide: insistir ou desistir?';
  }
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
  salaAtual = d.code;
  meuId = d.meuId;
  souEspectador = !!d.souEspectador;
  chatMsgs = d.chat || chatMsgs;
  aplicarTema(d.tema);
  const s = d.jogo;
  $('btn-convidar').classList.toggle('hidden', !!d.tutorial);
  btnAuto.classList.toggle('hidden', !!d.tutorial);
  mostrar('tela-jogo');
  const eu = s.players.find((p) => p.id === meuId);

  // se não é mais a minha vez, descarta a ação que eu estava montando
  const minhaVez = s.phase === 'turn' && s.turn === meuId && !!eu && eu.alive;
  if (!minhaVez) acaoEmCurso = null;

  // quando chega a hora de decidir, o painel de ações reabre (celular)
  const agir = precisaAgir(s);
  if (agir && !agiaAntes) acoesRecolhidas = false;

  // nova partida (revanche): zera o que era da partida anterior
  if (faseAnterior === 'over' && s.phase !== 'over') {
    moedasAnteriores = {};
    logSeqAnterior = null;
    turnoAnterior = null;
  }

  $('barra-info').textContent =
    'Sala ' + d.code + (d.espectadores ? ' · 👁 ' + d.espectadores : '') + (souEspectador ? ' · Você está assistindo' : '');

  // ----- linhas novas do histórico (para sons e animações) -----
  let novas = [];
  if (logSeqAnterior !== null && s.logSeq > logSeqAnterior) {
    novas = s.logs.slice(-Math.min(s.logs.length, s.logSeq - logSeqAnterior));
  }
  logSeqAnterior = s.logSeq;

  // ----- mesa (atualizada no lugar, sem redesenhar tudo) -----
  const algumVirou = atualizarMesa(s);
  marcarAlvos(s);
  animarTurno(s);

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
  painel.classList.toggle('sua-vez', minhaVez);
  painel.classList.toggle('recolhido', acoesRecolhidas);

  const alca = el('button', 'acoes-alca', acoesRecolhidas ? '▴ Mostrar ações' : '▾ Recolher');
  alca.onclick = () => {
    acoesRecolhidas = !acoesRecolhidas;
    if (ultimo) renderJogo(ultimo);
  };
  painel.appendChild(alca);

  if (d.tutorial && d.tutor) painel.appendChild(criarTutor(d.tutor));
  const info = el('div', 'info');
  painel.appendChild(info);

  if (s.phase === 'over') {
    info.textContent = d.tutorial ? '🎉 Você venceu o tutorial!' : '🏆 ' + s.winner + ' venceu!';
    const ver = el('button', '', '📊 Ver resultado');
    ver.onclick = () => {
      vitoriaFechada = false;
      renderJogo(ultimo);
    };
    if (!d.tutorial) painel.appendChild(ver);
    if (vitoriaFechada) botoesFimDeJogo(d, painel, false);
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
      botoesDeReacao(s, painel, d.tutorial ? d.tutor : null);
    } else {
      painel.appendChild(el('div', '', souEspectador ? 'Os jogadores estão decidindo...' : 'Aguardando os outros jogadores...'));
    }
  } else if (s.phase === 'turn') {
    if (minhaVez) {
      if (acaoEmCurso) painelAcaoEmCurso(s, painel, info);
      else painelDeAcoes(s, eu, painel, info);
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

  // ----- tela de vitória -----
  if (s.phase === 'over') {
    if (d.tutorial) {
      $('vitoria').classList.add('hidden'); // no tutorial, o balão do professor faz o encerramento
      if (!confeteFeito) {
        confeteFeito = true;
        lancarConfete();
      }
    } else if (!vitoriaFechada && s.resumo) {
      renderVitoria(d, s);
      $('vitoria').classList.remove('hidden');
      if (!confeteFeito) {
        confeteFeito = true;
        lancarConfete();
      }
    } else {
      $('vitoria').classList.add('hidden');
    }
  } else {
    vitoriaFechada = false;
    confeteFeito = false;
    $('vitoria').classList.add('hidden');
  }

  // ----- cronômetro, carta revelada, anúncio da ação e passar automático -----
  atualizarCronometro(s, d.recebidoEm || Date.now());
  processarEventos(s);
  atualizarAnuncio(s);
  verificarAutoPasse(s);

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
  if (agir && !agiaAntes) {
    som('vez');
    if (document.hidden) piscar(true, s.phase === 'turn' ? '🔔 Sua vez!' : '🔔 Sua resposta!');
  }
  if (!agir) piscar(false);
  agiaAntes = agir;
}