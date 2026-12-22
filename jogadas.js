// Tabela das jogadas do jogo.
// O mesmo código serve para jogadores, bots, tutorial e testes.
const JOGADAS = {
  acao: (g, a, id) => g.action(id, a || {}),
  passar: (g, a, id) => g.pass(id),
  contestar: (g, a, id) => g.challenge(id),
  insistir: (g, a, id) => g.insistir(id),
  desistir: (g, a, id) => g.desistir(id),
  bloquear: (g, char, id) => g.block(id, char),
  perder: (g, idx, id) => g.chooseLose(id, idx),
  trocar: (g, idxs, id) => g.chooseExchange(id, idxs),
  inspecionar_escolher: (g, idx, id) => g.inspectPick(id, idx),
  inspecionar_decidir: (g, forcar, id) => g.inspectDecide(id, forcar === true),
  golpe_trocar: (g, idx, id) => g.chooseSwap(id, idx),
};

module.exports = { JOGADAS };