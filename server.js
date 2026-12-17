const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { Game } = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.get('/health', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public')));

const salas = {}; // código -> { code, host, players:[{id,name}], game }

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

function transmitir(sala) {
  const lobby = { code: sala.code, host: sala.host, players: sala.players };
  for (const p of sala.players) {
    if (sala.game) {
      io.to(p.id).emit('state', { code: sala.code, host: sala.host, jogo: sala.game.view(p.id) });
    } else {
      io.to(p.id).emit('lobby', lobby);
    }
  }
}

function sairDaSala(socket) {
  const code = socket.data.code;
  const sala = salas[code];
  socket.data.code = null;
  if (!sala) return;
  socket.leave(code);
  sala.players = sala.players.filter((p) => p.id !== socket.id);
  if (sala.game) sala.game.forfeit(socket.id);
  if (sala.players.length === 0) {
    delete salas[code];
    return;
  }
  if (sala.host === socket.id) sala.host = sala.players[0].id;
  transmitir(sala);
}

io.on('connection', (socket) => {
  socket.on('criar_sala', (nome) => {
    sairDaSala(socket);
    const code = gerarCodigo();
    const sala = { code, host: socket.id, players: [{ id: socket.id, name: limparNome(nome) }], game: null };
    salas[code] = sala;
    socket.join(code);
    socket.data.code = code;
    transmitir(sala);
  });

  socket.on('entrar_sala', (dados) => {
    const { code, nome } = dados || {};
    const sala = salas[String(code || '').toUpperCase().trim()];
    if (!sala) return socket.emit('erro', 'Sala não encontrada.');
    if (sala.game) return socket.emit('erro', 'A partida já começou.');
    if (sala.players.length >= 10) return socket.emit('erro', 'A sala está cheia (máx. 10).');
    sairDaSala(socket);
    sala.players.push({ id: socket.id, name: limparNome(nome) });
    socket.join(sala.code);
    socket.data.code = sala.code;
    transmitir(sala);
  });

  socket.on('iniciar', () => {
    const sala = salas[socket.data.code];
    if (!sala || sala.game) return;
    if (sala.host !== socket.id) return socket.emit('erro', 'Só o anfitrião pode iniciar.');
    if (sala.players.length < 2) return socket.emit('erro', 'São necessários pelo menos 2 jogadores.');
    sala.game = new Game(sala.players);
    transmitir(sala);
  });

  socket.on('reiniciar', () => {
    const sala = salas[socket.data.code];
    if (!sala || !sala.game || sala.game.phase !== 'over' || sala.host !== socket.id) return;
    sala.game = null;
    transmitir(sala);
  });

  const jogada = (evento, fn) =>
    socket.on(evento, (arg) => {
      const sala = salas[socket.data.code];
      if (!sala || !sala.game) return;
      let erro;
      try {
        erro = fn(sala.game, arg);
      } catch (e) {
        console.error(e);
        erro = 'Erro interno.';
      }
      if (erro) socket.emit('erro', erro);
      transmitir(sala);
    });

  jogada('acao', (g, a) => g.action(socket.id, a || {}));
  jogada('passar', (g) => g.pass(socket.id));
  jogada('contestar', (g) => g.challenge(socket.id));
  jogada('bloquear', (g, char) => g.block(socket.id, char));
  jogada('perder', (g, idx) => g.chooseLose(socket.id, idx));
  jogada('trocar', (g, idxs) => g.chooseExchange(socket.id, idxs));
  jogada('inspecionar_escolher', (g, idx) => g.inspectPick(socket.id, idx));
  jogada('inspecionar_decidir', (g, forcar) => g.inspectDecide(socket.id, forcar === true));
  jogada('golpe_trocar', (g, idx) => g.chooseSwap(socket.id, idx));

  socket.on('disconnect', () => sairDaSala(socket));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Coup rodando em http://localhost:${PORT}`));