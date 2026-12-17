const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { Game } = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.get('/health', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public')));

// sala: { code, host, players:[], espectadores:[], game, chat:[], placar:{}, partidas }
// jogador: { id (público), token (secreto), name, avatar, sid (socket atual), online, timer }
const salas = {};
const porToken = {}; // token -> { code }

const GRACE_LOBBY = 30 * 1000; // tempo para reconectar no lobby
const GRACE_JOGO = 120 * 1000; // tempo para reconectar durante a partida
const REACOES = ['😈', '🤔', '😱', '😂', '👏', '😡', '🤫', '👑'];
const AVATARES = ['👑', '🦊', '🐺', '🦉', '🐉', '🦁', '🐙', '🦅', '🐻', '🐸', '🐱', '🦄'];
const CORES = ['#c92a2a', '#e8590c', '#2f9e44', '#1c7ed6', '#7048e8', '#d6336c', '#0ca678', '#868e96'];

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
  const n = String(nome || '').trim().slice(0, 16);
  return n || 'Jogador';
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

// ---------- placar da sessão ----------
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

// ---------- envio do estado ----------
function enviar(sala, p) {
  if (!p.online || !p.sid) return;
  const base = {
    code: sala.code,
    host: sala.host,
    meuId: p.id,
    chat: sala.chat,
    espectadores: sala.espectadores.length,
    partidas: sala.partidas,
    placar: placarLista(sala),
  };
  if (sala.game) {
    const jogo = sala.game.view(p.id);
    jogo.players.forEach((j) => {
      const x = sala.players.find((q) => q.id === j.id);
      j.online = x ? x.online : false;
      j.avatar = x ? x.avatar : null;
    });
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
  [...sala.players, ...sala.espectadores].forEach((p) => enviar(sala, p));
}

// ---------- saída da sala ----------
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

// ---------- conexões ----------
io.use((socket, next) => {
  const t = socket.handshake.auth && socket.handshake.auth.token;
  if (!tokenValido(t)) return next(new Error('token inválido'));
  socket.data.token = t;
  next();
});

io.on('connection', (socket) => {
  const token = socket.data.token;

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
    const sala = { code, host: p.id, players: [p], espectadores: [], game: null, chat: [], placar: {}, partidas: 0 };
    salas[code] = sala;
    porToken[token] = { code };
    socket.join(code);
    transmitir(sala);
  });

  socket.on('entrar_sala', (dados) => {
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
    sala.game = new Game(sala.players);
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
  let ultimaReacao = 0;

  socket.on('chat', (texto) => {
    const { sala, p } = contexto(token);
    if (!sala || !p) return;
    const agora = Date.now();
    if (agora - ultimoChat < 700) return;
    ultimoChat = agora;
    const t = String(texto || '').trim().slice(0, 200);
    if (!t) return;
    const msg = { nome: p.name, texto: t, espectador: !sala.players.includes(p) };
    sala.chat.push(msg);
    if (sala.chat.length > 50) sala.chat.shift();
    io.to(sala.code).emit('chat', msg);
  });

  socket.on('reacao', (emoji) => {
    const { sala, p } = contexto(token);
    if (!sala || !p || !REACOES.includes(emoji)) return;
    const agora = Date.now();
    if (agora - ultimaReacao < 500) return;
    ultimaReacao = agora;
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