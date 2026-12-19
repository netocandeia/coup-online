const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { Game } = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e4 }); // recusa pacotes acima de 10 KB

app.get('/health', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public')));

// ================= configurações =================
const GRACE_LOBBY = 30 * 1000; // tempo para reconectar no lobby
const GRACE_JOGO = 120 * 1000; // tempo para reconectar durante a partida
const TURNO_MS = 90 * 1000; // tempo de cada jogada: 1 minuto e 30 segundos
const MAX_INATIVIDADES = 3; // jogadas automáticas seguidas até o jogador ser removido (0 = nunca remove)

// proteção contra abuso
const MAX_SALAS_TOTAL = 100;
const MAX_SALAS_POR_IP = 3;
const MAX_CONEXOES_POR_IP = 20;
const PALAVRAS_PROIBIDAS = []; // ex.: ['palavra1', 'palavra2'] (vazio = não filtra nada)

const REACOES = ['😈', '🤔', '😱', '😂', '👏', '😡', '🤫', '👑'];
const AVATARES = ['👑', '🦊', '🐺', '🦉', '🐉', '🦁', '🐙', '🦅', '🐻', '🐸', '🐱', '🦄'];
const CORES = ['#c92a2a', '#e8590c', '#2f9e44', '#1c7ed6', '#7048e8', '#d6336c', '#0ca678', '#868e96'];
const TAPETES = ['vinho', 'verde', 'azul', 'roxo'];
const VERSOS = ['classico', 'ouro', 'esmeralda', 'safira'];

// sala: { code, host, players:[], espectadores:[], game, chat:[], placar:{}, partidas, ip, afk, timer... }
// jogador: { id (público), token (secreto), name, avatar, sid (socket atual), online, timer }
const salas = {};
const porToken = {}; // token -> { code }
const conexoes = new Map(); // ip -> número de conexões abertas

// ================= limitador de frequência =================
function limitador(max, janelaMs) {
  const marcas = new Map();
  setInterval(() => {
    const agora = Date.now();
    for (const [chave, lista] of marcas) {
      const recentes = lista.filter((t) => agora - t < janelaMs);
      if (recentes.length) marcas.set(chave, recentes);
      else marcas.delete(chave);
    }
  }, 5 * 60 * 1000).unref();

  return (chave) => {
    const agora = Date.now();
    const lista = (marcas.get(chave) || []).filter((t) => agora - t < janelaMs);
    if (lista.length >= max) {
      marcas.set(chave, lista);
      return false;
    }
    lista.push(agora);
    marcas.set(chave, lista);
    return true;
  };
}

const podeCriarSala = limitador(5, 10 * 60 * 1000); // por IP
const podeEntrarSala = limitador(10, 60 * 1000); // por IP
const podeEnviarChat = limitador(10, 60 * 1000); // por jogador
const podeReagir = limitador(30, 60 * 1000); // por jogador
const podeEnviarEvento = limitador(40, 5 * 1000); // por conexão

// ================= utilidades =================
function ipDe(socket) {
  const xff = socket.handshake.headers['x-forwarded-for'];
  const bruto = xff ? String(xff).split(',')[0].trim() : socket.handshake.address;
  return bruto || 'desconhecido';
}

function novoId() {
  return crypto.randomBytes(6).toString('hex');
}

function gerarCodigo() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => letras[Math.floor(Math.random() * letras.length)]).join('');
  } while (salas[code]);
  return code;
}

function limparNome(nome) {
  const n = String(nome || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
  return n || 'Jogador';
}

function escaparRegex(t) {
  return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function limparTextoChat(t) {
  let s = String(t || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  s = s.replace(/(https?:\/\/|www\.)\S+/gi, '[link removido]');
  for (const w of PALAVRAS_PROIBIDAS) {
    if (!w) continue;
    s = s.replace(new RegExp(escaparRegex(w), 'gi'), '***');
  }
  return s;
}

function limparAvatar(a) {
  return {
    emoji: a && AVATARES.includes(a.emoji) ? a.emoji : AVATARES[0],
    cor: a && CORES.includes(a.cor) ? a.cor : CORES[0],
  };
}

function tokenValido(t) {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(t);
}

function contexto(token) {
  const reg = porToken[token];
  if (!reg) return {};
  const sala = salas[reg.code];
  if (!sala) return {};
  const p =
    sala.players.find((x) => x.token === token) ||
    sala.espectadores.find((x) => x.token === token);
  return p ? { sala, p } : {};
}

// ================= placar da sessão =================
function garantirPlacar(sala) {
  sala.players.forEach((p) => {
    if (!sala.placar[p.id]) sala.placar[p.id] = { nome: p.name, avatar: p.avatar, vitorias: 0 };
    else {
      sala.placar[p.id].nome = p.name;
      sala.placar[p.id].avatar = p.avatar;
    }
  });
}

function registrarFim(sala) {
  const g = sala.game;
  if (!g || g.phase !== 'over' || g.registrado) return;
  g.registrado = true;
  sala.partidas++;
  if (g.winnerId) {
    if (!sala.placar[g.winnerId]) sala.placar[g.winnerId] = { nome: g.winner, avatar: null, vitorias: 0 };
    sala.placar[g.winnerId].vitorias++;
  }
}

function placarLista(sala) {
  return Object.entries(sala.placar)
    .map(([id, v]) => ({ id, nome: v.nome, avatar: v.avatar, vitorias: v.vitorias }))
    .sort((a, b) => b.vitorias - a.vitorias);
}

// ================= cronômetro de turno =================
function limparTimer(sala) {
  if (sala.timer) clearTimeout(sala.timer);
  sala.timer = null;
  sala.timerChave = null;
  sala.timerPrazo = null;
  sala.timerIds = [];
}

function agendarTimer(sala) {
  const g = sala.game;
  const espera = g && g.phase !== 'over' ? g.esperando() : null;
  if (!espera) return limparTimer(sala);
  sala.timerIds = espera.ids; // quem ainda falta responder
  if (sala.timerChave === espera.chave) return; // mesma espera: mantém o prazo
  if (sala.timer) clearTimeout(sala.timer);
  sala.timerChave = espera.chave;
  sala.timerPrazo = Date.now() + TURNO_MS;
  sala.timer = setTimeout(() => estouroDeTempo(sala, espera.chave), TURNO_MS);
}

function estouroDeTempo(sala, chave) {
  const g = sala.game;
  if (!g || sala.timerChave !== chave) return;
  const espera = g.esperando();
  if (!espera || espera.chave !== chave) return;
  sala.timer = null;
  try {
    g.autoPlay(espera.ids);
    espera.ids.forEach((id) => {
      sala.afk[id] = (sala.afk[id] || 0) + 1;
      if (MAX_INATIVIDADES > 0 && sala.afk[id] >= MAX_INATIVIDADES) {
        g.forfeit(id, 'foi removido por inatividade.');
      }
    });
  } catch (e) {
    console.error('Erro na jogada automática:', e);
  }
  transmitir(sala);
}

// ================= envio do estado =================
function enviar(sala, p) {
  if (!p.online || !p.sid) return;
  const base = {
    code: sala.code,
    host: sala.host,
    meuId: p.id,
    chat: sala.chat,
    espectadores: sala.espectadores.length,
    partidas: sala.partidas,
    tema: sala.tema,
    placar: placarLista(sala),
  };
  if (sala.game) {
    const jogo = sala.game.view(p.id);
    jogo.players.forEach((j) => {
      const x = sala.players.find((q) => q.id === j.id);
      j.online = x ? x.online : false;
      j.avatar = x ? x.avatar : null;
    });
    jogo.timer =
      sala.timerPrazo && sala.game.phase !== 'over'
        ? { restante: Math.max(0, sala.timerPrazo - Date.now()), total: TURNO_MS, ids: sala.timerIds }
        : null;
    io.to(p.sid).emit('state', { ...base, souEspectador: !sala.players.includes(p), jogo });
  } else {
    io.to(p.sid).emit('lobby', {
      ...base,
      players: sala.players.map((q) => ({ id: q.id, name: q.name, online: q.online, avatar: q.avatar })),
    });
  }
}

function transmitir(sala) {
  garantirPlacar(sala);
  registrarFim(sala);
  agendarTimer(sala);
  [...sala.players, ...sala.espectadores].forEach((p) => enviar(sala, p));
}

// ================= saída da sala =================
function sairDaSala(token) {
  const reg = porToken[token];
  if (!reg) return;
  delete porToken[token];
  const sala = salas[reg.code];
  if (!sala) return;
  const p =
    sala.players.find((x) => x.token === token) ||
    sala.espectadores.find((x) => x.token === token);
  if (!p) return;

  if (p.timer) {
    clearTimeout(p.timer);
    p.timer = null;
  }
  const sock = io.sockets.sockets.get(p.sid);
  if (sock) sock.leave(sala.code);

  const eraJogador = sala.players.includes(p);
  sala.players = sala.players.filter((x) => x !== p);
  sala.espectadores = sala.espectadores.filter((x) => x !== p);
  if (eraJogador && sala.game) sala.game.forfeit(p.id);

  if (sala.players.length === 0) {
    limparTimer(sala);
    io.to(sala.code).emit('sala_encerrada');
    sala.espectadores.forEach((e) => {
      if (e.timer) clearTimeout(e.timer);
      delete porToken[e.token];
    });
    delete salas[sala.code];
    return;
  }
  if (sala.host === p.id) sala.host = sala.players[0].id;
  transmitir(sala);
}

// ================= conexões =================
io.use((socket, next) => {
  const t = socket.handshake.auth && socket.handshake.auth.token;
  if (!tokenValido(t)) return next(new Error('token inválido'));
  if ((conexoes.get(ipDe(socket)) || 0) >= MAX_CONEXOES_POR_IP)
    return next(new Error('muitas conexões deste endereço'));
  socket.data.token = t;
  next();
});

io.on('connection', (socket) => {
  const token = socket.data.token;
  const ip = ipDe(socket);

  // contagem de conexões por IP
  conexoes.set(ip, (conexoes.get(ip) || 0) + 1);
  socket.on('disconnect', () => {
    const n = (conexoes.get(ip) || 1) - 1;
    if (n <= 0) conexoes.delete(ip);
    else conexoes.set(ip, n);
  });

  // limite geral de eventos por conexão
  socket.use((pacote, next) => {
    if (podeEnviarEvento(socket.id)) return next();
    socket.data.excessos = (socket.data.excessos || 0) + 1;
    if (socket.data.excessos >= 5) {
      socket.emit('erro', 'Você foi desconectado por enviar comandos rápido demais.');
      socket.disconnect(true);
    }
    // o evento excedente é ignorado (next não é chamado)
  });

  // Reconexão: se este token já está numa sala, volta para ela
  const ctx = contexto(token);
  if (ctx.sala && ctx.p) {
    const { sala, p } = ctx;
    if (p.timer) {
      clearTimeout(p.timer);
      p.timer = null;
    }
    p.sid = socket.id;
    p.online = true;
    socket.join(sala.code);
    transmitir(sala);
  } else {
    socket.emit('sem_sala');
  }

  socket.on('criar_sala', (dados) => {
    const d = dados && typeof dados === 'object' ? dados : { nome: dados };
    sairDaSala(token);

    if (Object.keys(salas).length >= MAX_SALAS_TOTAL)
      return socket.emit('erro', 'O servidor está cheio no momento. Tente de novo mais tarde.');
    const minhas = Object.values(salas).filter((s) => s.ip === ip).length;
    if (minhas >= MAX_SALAS_POR_IP)
      return socket.emit('erro', 'Você já tem salas abertas demais. Feche alguma antes de criar outra.');
    if (!podeCriarSala(ip))
      return socket.emit('erro', 'Você criou salas demais em pouco tempo. Espere alguns minutos.');

    const code = gerarCodigo();
    const p = {
      id: novoId(),
      token,
      name: limparNome(d.nome),
      avatar: limparAvatar(d.avatar),
      sid: socket.id,
      online: true,
      timer: null,
    };
    const sala = {
      code,
      host: p.id,
      players: [p],
      espectadores: [],
      game: null,
      chat: [],
      placar: {},
      partidas: 0,
      tema: { tapete: 'vinho', verso: 'classico' },
      ip,
      afk: {},
      timer: null,
      timerChave: null,
      timerPrazo: null,
      timerIds: [],
    };
    salas[code] = sala;
    porToken[token] = { code };
    socket.join(code);
    transmitir(sala);
  });

  socket.on('entrar_sala', (dados) => {
    if (!podeEntrarSala(ip)) return socket.emit('erro', 'Muitas tentativas. Espere um minuto.');
    const { code, nome, avatar } = dados || {};
    const codigo = String(code || '').toUpperCase().trim();
    const sala = salas[codigo];
    if (!sala) return socket.emit('erro', 'Sala não encontrada.');

    const reg = porToken[token];
    if (reg && reg.code === codigo) return transmitir(sala); // já está nesta sala

    if (!sala.game && sala.players.length >= 10) return socket.emit('erro', 'A sala está cheia (máx. 10).');
    if (sala.espectadores.length >= 20) return socket.emit('erro', 'A sala está cheia de espectadores.');

    sairDaSala(token);
    const p = {
      id: novoId(),
      token,
      name: limparNome(nome),
      avatar: limparAvatar(avatar),
      sid: socket.id,
      online: true,
      timer: null,
    };
    if (sala.game) {
      sala.espectadores.push(p);
      socket.emit('aviso', 'A partida já começou: você entrou como espectador.');
    } else {
      sala.players.push(p);
    }
    porToken[token] = { code: sala.code };
    socket.join(sala.code);
    transmitir(sala);
  });

  socket.on('sair', () => {
    sairDaSala(token);
    socket.emit('sem_sala');
  });

  socket.on('iniciar', () => {
    const { sala, p } = contexto(token);
    if (!sala || !p || sala.game) return;
    if (sala.host !== p.id) return socket.emit('erro', 'Só o anfitrião pode iniciar.');
    if (sala.players.length < 2) return socket.emit('erro', 'São necessários pelo menos 2 jogadores.');
    sala.afk = {};
    sala.game = new Game(sala.players);
    transmitir(sala);
  });

  // Voltar ao lobby depois do fim da partida
  socket.on('reiniciar', () => {
    const { sala, p } = contexto(token);
    if (!sala || !p || !sala.game || sala.game.phase !== 'over' || sala.host !== p.id) return;
    sala.game = null;
    while (sala.espectadores.length && sala.players.length < 10) {
      sala.players.push(sala.espectadores.shift());
    }
    transmitir(sala);
  });

  // Revanche: nova partida na hora, com os mesmos jogadores
  socket.on('revanche', () => {
    const { sala, p } = contexto(token);
    if (!sala || !p || !sala.game || sala.game.phase !== 'over' || sala.host !== p.id) return;
    sala.players.filter((x) => !x.online).forEach((x) => sairDaSala(x.token));
    while (sala.espectadores.length && sala.players.length < 10) {
      sala.players.push(sala.espectadores.shift());
    }
    if (sala.players.length < 2) return socket.emit('erro', 'São necessários pelo menos 2 jogadores online para a revanche.');
    sala.afk = {};
    sala.game = new Game(sala.players);
    transmitir(sala);
  });

    // O anfitrião escolhe o tema da mesa (só no lobby)
  socket.on('tema', (dados) => {
    const { sala, p } = contexto(token);
    if (!sala || !p || sala.game || sala.host !== p.id) return;
    const d = dados || {};
    if (TAPETES.includes(d.tapete)) sala.tema.tapete = d.tapete;
    if (VERSOS.includes(d.verso)) sala.tema.verso = d.verso;
    transmitir(sala);
  });

  // ---------- jogadas ----------
  const jogada = (evento, fn) =>
    socket.on(evento, (arg) => {
      const { sala, p } = contexto(token);
      if (!sala || !sala.game || !p || !sala.players.includes(p)) return;
      let erro;
      try {
        erro = fn(sala.game, arg, p.id);
      } catch (e) {
        console.error(e);
        erro = 'Erro interno.';
      }
      if (erro) socket.emit('erro', erro);
      else sala.afk[p.id] = 0; // jogou por conta própria: zera as faltas de tempo
      transmitir(sala);
    });

  jogada('acao', (g, a, id) => g.action(id, a || {}));
  jogada('passar', (g, a, id) => g.pass(id));
  jogada('contestar', (g, a, id) => g.challenge(id));
  jogada('bloquear', (g, char, id) => g.block(id, char));
  jogada('perder', (g, idx, id) => g.chooseLose(id, idx));
  jogada('trocar', (g, idxs, id) => g.chooseExchange(id, idxs));
  jogada('inspecionar_escolher', (g, idx, id) => g.inspectPick(id, idx));
  jogada('inspecionar_decidir', (g, forcar, id) => g.inspectDecide(id, forcar === true));
  jogada('golpe_trocar', (g, idx, id) => g.chooseSwap(id, idx));

  // ---------- chat e reações ----------
  let ultimoChat = 0;

  socket.on('chat', (texto) => {
    const { sala, p } = contexto(token);
    if (!sala || !p) return;
    const agora = Date.now();
    if (agora - ultimoChat < 700) return;
    ultimoChat = agora;
    if (!podeEnviarChat(token)) return socket.emit('erro', 'Calma! Você está enviando mensagens rápido demais.');
    const t = limparTextoChat(texto);
    if (!t) return;
    const msg = { nome: p.name, texto: t, espectador: !sala.players.includes(p) };
    sala.chat.push(msg);
    if (sala.chat.length > 50) sala.chat.shift();
    io.to(sala.code).emit('chat', msg);
  });

  socket.on('reacao', (emoji) => {
    const { sala, p } = contexto(token);
    if (!sala || !p || !REACOES.includes(emoji)) return;
    if (!podeReagir(token)) return;
    io.to(sala.code).emit('reacao', { id: p.id, emoji });
  });

  // ---------- desconexão (com tempo para reconectar) ----------
  socket.on('disconnect', () => {
    const { sala, p } = contexto(token);
    if (!sala || !p || p.sid !== socket.id) return;
    p.online = false;
    const ms = sala.game && sala.players.includes(p) ? GRACE_JOGO : GRACE_LOBBY;
    p.timer = setTimeout(() => sairDaSala(p.token), ms);
    transmitir(sala);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Coup rodando em http://localhost:${PORT}`));