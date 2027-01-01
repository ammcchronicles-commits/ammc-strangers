const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http, { maxHttpBufferSize: 4096 });
app.get('/', (q, r) => r.sendFile(__dirname + '/index.html'));
app.get('/logo.png', (q, r) => r.sendFile(__dirname + '/logo.png'));

let waiting = null;
const reports = new Map(), banned = new Map();
const ipOf = s => String(s.handshake.headers['x-forwarded-for'] || s.handshake.address).split(',')[0].trim();
io.use((s, next) => {
  if (banned.get(ipOf(s)) > Date.now()) return next(new Error('banned'));
  next();
});

function leave(s) {
  if (waiting === s) waiting = null;
  const p = s.partner;
  if (p) { s.partner = p.partner = null; p.emit('left'); }
}

io.on('connection', s => {
  s.blocked = new Set();
  s.last = 0;
  s.on('find', () => {
    leave(s);
    const w = waiting;
    if (w && !s.blocked.has(w.id) && !w.blocked.has(s.id)) {
      waiting = null; s.partner = w; w.partner = s;
      s.emit('matched'); w.emit('matched');
    } else { waiting = s; s.emit('waiting'); }
  });
  s.on('msg', t => {
    if (!s.partner || typeof t !== 'string' || Date.now() - s.last < 500) return;
    s.last = Date.now();
    if (/https?:|www\.|[0-9০-৯][0-9০-৯\s-]{8,}/i.test(t)) return s.emit('blocked');
    s.partner.emit('msg', t.slice(0, 500));
  });
  s.on('report', () => {
    if (!s.partner) return;
    console.log('REPORT', new Date().toISOString(), s.partner.id);
    const p = s.partner, ip = ipOf(p);
    s.blocked.add(p.id);
    const by = reports.get(ip) || new Set();
    reports.set(ip, by.add(ipOf(s)));
    if (by.size >= 3) { banned.set(ip, Date.now() + 864e5); reports.delete(ip); setTimeout(() => p.disconnect(true), 100); }
    leave(s); s.emit('reported');
  });
  s.on('disconnect', () => leave(s));
});

http.listen(process.env.PORT || 3000, () => console.log('running'));
io.on('connection', s => {
  const count = () => io.emit('count', io.engine.clientsCount);
  count();
  s.on('disconnect', () => setTimeout(count, 100));
});
