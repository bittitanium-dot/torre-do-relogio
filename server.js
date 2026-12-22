const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const MAX = 10; // máximo de jogadores por sala
const NOMES = ['Gigi', 'Bebê', 'Totó', 'Sabão', 'Germe'];

// Mostra a página do jogo
const server = http.createServer((req, res) => {
  fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, d) => {
    if (e) { res.writeHead(404); return res.end('Arquivo não encontrado'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(d);
  });
});

const wss = new WebSocketServer({ server });
const rooms = {};

function novoCodigo() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join(''); } while (rooms[c]);
  return c;
}
const tx = (w, o) => { if (w.readyState === 1) w.send(JSON.stringify(o)); };
const limpa = n => String(n || 'Jogador').replace(/[<>&"'`$\\]/g, '').trim().slice(0, 12) || 'Jogador';

function lobby(r) {
  const slots = [...r.m.values()].map(m => ({ n: m.n, id: m.id, c: m.c }));
  for (const w of r.m.keys()) tx(w, { t: 'lobby', slots });
}

wss.on('connection', ws => {
  let r = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 'ping') {
      tx(ws, { t: 'pong', ts: m.ts });
    } else if (m.t === 'create') {
      const c = novoCodigo();
      r = rooms[c] = { c, h: ws, m: new Map(), n: 0, on: false };
      r.m.set(ws, { id: r.n++, n: limpa(m.name), c: -1, g: -1 });
      tx(ws, { t: 'room', code: c, id: 0, host: true });
      lobby(r);
    } else if (m.t === 'join') {
      const q = rooms[String(m.code || '').toUpperCase()];
      if (!q) return tx(ws, { t: 'err', m: 'Sala não encontrada' });
      if (q.on) return tx(ws, { t: 'err', m: 'O jogo dessa sala já começou' });
      if (q.m.size >= MAX) return tx(ws, { t: 'err', m: 'Sala cheia (máximo ' + MAX + ')' });
      r = q;
      r.m.set(ws, { id: r.n++, n: limpa(m.name), c: -1, g: -1 });
      tx(ws, { t: 'room', code: r.c, id: r.m.get(ws).id, host: false });
      lobby(r);
    } else if (!r) {
      return;
    } else if (m.t === 'pick') {
      // pode repetir personagem
      if (!r.on && m.c >= 0 && m.c < 5) r.m.get(ws).c = m.c;
      lobby(r);
    } else if (m.t === 'start' && ws === r.h && !r.on) {
      r.on = true;
      const hs = [...r.m.entries()];
      const usos = c => hs.filter(([, x]) => x.c === c).length;
      const list = [];
      for (const [, me] of hs) {
        if (me.c < 0) { let b = 0; for (let c = 1; c < 5; c++) if (usos(c) < usos(b)) b = c; me.c = b; }
        list.push({ n: me.n, c: me.c, h: 1 });
      }
      const cnt = c => list.filter(x => x.c === c).length;
      while (list.length < 5) { // robôs completam até 5
        let b = 0; for (let c = 1; c < 5; c++) if (cnt(c) < cnt(b)) b = c;
        list.push({ n: NOMES[b], c: b, h: 0 });
      }
      hs.forEach(([w, me], g) => { me.g = g; tx(w, { t: 'start', me: g, list, host: w === r.h }); });
    } else if (m.t === 'in' && r.on) {
      m.c = r.m.get(ws).g;
      tx(r.h, m);
    } else if (m.t === 'snap' && ws === r.h) {
      for (const w of r.m.keys()) if (w !== r.h) tx(w, m);
    }
  });
  ws.on('close', () => {
    if (!r) return;
    if (ws === r.h) {
      for (const w of r.m.keys()) if (w !== ws) tx(w, { t: 'end' });
      delete rooms[r.c];
    } else {
      const me = r.m.get(ws);
      r.m.delete(ws);
      if (r.on) tx(r.h, { t: 'left', c: me.g }); else lobby(r);
    }
  });
});

server.listen(process.env.PORT || 3000, () => console.log('Servidor rodando'));
