const socket = io();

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

const $ = (id) => document.getElementById(id);
let ultimo = null; // último estado recebido (usado pelo botão Cancelar)
let cartasAnteriores = {}; // guarda quais cartas já estavam reveladas (para a animação de virar)

function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
}

function mostrar(tela) {
  for (const t of ['tela-inicio', 'tela-lobby', 'tela-jogo']) $(t).classList.toggle('hidden', t !== tela);
}

function toast(msg) {
  const e = $('erro');
  e.textContent = msg;
  e.style.display = 'block';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (e.style.display = 'none'), 3000);
}

// ---------- carta de consulta (vira ao clicar) ----------
$('ref-carta').onclick = () => $('ref-carta').classList.toggle('virada');

// ---------- início e lobby ----------
$('btn-criar').onclick = () => socket.emit('criar_sala', $('nome').value);
$('btn-entrar').onclick = () => socket.emit('entrar_sala', { code: $('codigo').value, nome: $('nome').value });
$('btn-iniciar').onclick = () => socket.emit('iniciar');

socket.on('erro', toast);

socket.on('lobby', (d) => {
  cartasAnteriores = {};
  mostrar('tela-lobby');
  $('lobby-codigo').textContent = d.code;
  const ul = $('lobby-lista');
  ul.innerHTML = '';
  d.players.forEach((p) => ul.appendChild(el('li', '', p.name + (p.id === d.host ? ' 👑' : ''))));
  const souHost = d.host === socket.id;
  $('btn-iniciar').classList.toggle('hidden', !souHost);
  $('lobby-aviso').textContent = souHost ? 'Mínimo de 2 jogadores.' : 'Aguardando o anfitrião iniciar...';
});

// ---------- jogo ----------
socket.on('state', (d) => renderJogo(d));

function cartaEl(c, minha, animar) {
  const e = el(
    'div',
    'carta' + (c.revealed ? ' revelada' : '') + (minha && c.char ? ' minha' : '') + (animar ? ' virando' : '')
  );

  const img = el('img');
  img.src = c.char ? `img/${c.char}.png` : 'img/verso.png';
  img.alt = c.char ? NOMES[c.char] : 'Carta oculta';
  img.draggable = false;
  // Se a imagem não existir, volta para o texto colorido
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
  if (pd.stage === 'blockchallenge') return `${nomeDe(s, pd.blocker)} bloqueia dizendo ter ${NOMES[pd.blockChar]}.`;
  let t = `${nomeDe(s, pd.actor)} usa ${ACOES[pd.type]}`;
  if (pd.target) t += ` em ${nomeDe(s, pd.target)}`;
  if (pd.char) t += ` — diz ter ${NOMES[pd.char]}`;
  return t;
}

function renderJogo(d) {
  ultimo = d;
  const s = d.jogo;
  mostrar('tela-jogo');
  const eu = s.players.find((p) => p.id === socket.id);

    // mesa em círculo
  const mesa = $('mesa');
  mesa.innerHTML = '';
  mesa.appendChild(el('div', 'tapete'));
  const centro = el('div', 'centro');
  centro.appendChild(el('div', 'centro-titulo', 'Baralho'));
  centro.appendChild(el('div', 'centro-num', String(s.deckCount)));
  mesa.appendChild(centro);

  const n = s.players.length;
  const meuIdx = Math.max(0, s.players.findIndex((p) => p.id === socket.id));
  const cartasAgora = {};
  s.players.forEach((p, k) => {
    const rel = (k - meuIdx + n) % n; // você sempre fica embaixo
    const ang = Math.PI / 2 + (rel * 2 * Math.PI) / n;
    const x = 50 + 40 * Math.cos(ang);
    const y = 50 + 34 * Math.sin(ang);
    const ehVez = p.id === s.turn && s.phase !== 'over' && p.alive;

    const box = el(
      'div',
      'jogador' + (ehVez ? ' vez' : '') + (p.alive ? '' : ' morto') + (p.id === socket.id ? ' eu' : '')
    );
    box.style.left = x + '%';
    box.style.top = y + '%';
    if (ehVez) box.appendChild(el('div', 'selo-vez', 'VEZ'));
    box.appendChild(el('div', 'nome', p.name + (p.id === socket.id ? ' (você)' : '')));
    box.appendChild(el('div', 'moedas', '🪙 ' + p.coins));

    const cartas = el('div', 'cartas');
    p.cards.forEach((c, i) => {
      const chave = p.id + ':' + i;
      cartasAgora[chave] = c.revealed;
      const virou = cartasAnteriores[chave] === false && c.revealed; // acabou de ser revelada
      cartas.appendChild(cartaEl(c, p.id === socket.id, virou));
    });
    box.appendChild(cartas);
    mesa.appendChild(box);
  });
  cartasAnteriores = cartasAgora;

    // painel de ações
  const painel = $('acoes');
  painel.innerHTML = '';
  painel.classList.toggle('sua-vez', s.phase === 'turn' && s.turn === socket.id && eu.alive);
  const info = el('div', 'info');
  painel.appendChild(info);

  if (s.phase === 'over') {
    info.textContent = `🏆 ${s.winner} venceu!`;
    if (d.host === socket.id) {
      const b = el('button', '', 'Jogar novamente');
      b.onclick = () => socket.emit('reiniciar');
      painel.appendChild(b);
    } else {
      painel.appendChild(el('div', '', 'Aguardando o anfitrião reiniciar...'));
    }
  } else if (s.phase === 'lose') {
    if (s.lose === socket.id) {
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
      info.textContent = `${nomeDe(s, s.lose)} está escolhendo qual influência perder...`;
    }
   } else if (s.phase === 'swap') {
    if (s.swap === socket.id) {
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
      info.textContent = `${nomeDe(s, s.swap)} está escolhendo qual carta revelar e trocar...`;
    }
  } else if (s.phase === 'exchange') {
    if (s.options) {
      const manter = eu.cards.filter((c) => !c.revealed).length;
      info.textContent = `Escolha ${manter} carta(s) para manter:`;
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
      info.textContent = `${nomeDe(s, s.turn)} está trocando cartas...`;
    }
  } else if (s.phase === 'inspect') {
    const ins = s.inspect;
    if (ins.step === 'pick' && ins.target === socket.id) {
      info.textContent = `O Inquisidor ${nomeDe(s, ins.actor)} quer ver uma das suas cartas. Escolha qual mostrar:`;
      const linha = el('div', 'cartas');
      eu.cards.forEach((c, i) => {
        if (c.revealed) return;
        const ce = cartaEl(c, true);
        ce.classList.add('clicavel');
        ce.onclick = () => socket.emit('inspecionar_escolher', i);
        linha.appendChild(ce);
      });
      painel.appendChild(linha);
    } else if (ins.step === 'decide' && ins.actor === socket.id) {
      info.textContent = `A carta de ${nomeDe(s, ins.target)} é:`;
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
      info.textContent = `${nomeDe(s, ins.target)} está escolhendo qual carta mostrar ao Inquisidor...`;
    } else {
      info.textContent = `${nomeDe(s, ins.actor)} está decidindo se força a troca...`;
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
        const b = el('button', '', `🛡️ Bloquear como ${NOMES[ch]}`);
        b.onclick = () => socket.emit('bloquear', ch);
        painel.appendChild(b);
      });
      const p = el('button', 'neutro', 'Deixar passar');
      p.onclick = () => socket.emit('passar');
      painel.appendChild(p);
    } else {
      painel.appendChild(el('div', '', 'Aguardando os outros jogadores...'));
    }
  } else if (s.phase === 'turn') {
    if (s.turn === socket.id && eu.alive) {
      info.textContent = eu.coins >= 10 ? 'Você tem 10 moedas: Golpe de Estado é obrigatório!' : 'Sua vez! Escolha uma ação:';
      for (const [tipo, rotulo] of Object.entries(ACOES)) {
        const b = el('button', '', rotulo);
        b.disabled = (eu.coins >= 10 && tipo !== 'golpe') || eu.coins < (CUSTO[tipo] || 0);
        b.onclick = () => (COM_ALVO.includes(tipo) ? escolherAlvo(tipo, s, painel) : socket.emit('acao', { type: tipo }));
        painel.appendChild(b);
      }
    } else {
      info.textContent = `Vez de ${nomeDe(s, s.turn)}...`;
    }
  }

  // log
  const log = $('log');
  log.innerHTML = '';
  s.logs.forEach((l) => log.appendChild(el('div', '', l)));
  log.scrollTop = log.scrollHeight;
}

// ---------- escolhas de alvo e do Golpe de Estado ----------
function botaoCancelar(painel) {
  const c = el('button', 'neutro', 'Cancelar');
  c.onclick = () => renderJogo(ultimo);
  painel.appendChild(c);
}

function escolherAlvo(tipo, s, painel) {
  painel.innerHTML = '';
  painel.appendChild(el('div', 'info', `${ACOES[tipo]} — escolha o alvo:`));
  s.players
    .filter((p) => p.alive && p.id !== socket.id)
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
    el('div', 'info', `Que personagem você acha que ${alvo.name} tem? Os 7 moedas são gastos de qualquer jeito.`)
  );
  Object.keys(NOMES).forEach((ch) => {
    const b = el('button', '', NOMES[ch]);
    b.onclick = () => socket.emit('acao', { type: 'golpe', target: alvo.id, guess: ch });
    painel.appendChild(b);
  });
  botaoCancelar(painel);
}
  
