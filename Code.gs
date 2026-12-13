/** TABLERO FAMILIAR MULTIJUGADOR (servidor)
 *  Archivos del proyecto: Code.gs (este), Banco.gs, Banco2.gs, Banco3.gs, Banco4.gs (preguntas) e Index.html (pantalla).
 *
 *  - Cada partida es una "sala" guardada en PropertiesService.
 *  - La pantalla central y los móviles consultan el estado (getState) y actúan con act().
 *  - Fases: lobby → roll (tirar) → ann (anuncio) → card (pregunta) → res (resultado) → roll, o rank (clasificación) si el equipo falla
 *  - Lo privado (palabra de mímica, dibujo, prohibidas) solo se envía al móvil del equipo que juega.
 */
const WEDGE = ["geo", "cie", "art", "cin", "mus", "dep"];       // 6 gajos
// 18 casillas normales (las otras 6 del anillo son las casillas de gajo), repartidas sin repetir vecinas
const NG = ["emo", "cin", "mus", "mim", "dep", "geo", "pro", "cie", "art", "mas", "dib", "dep", "rap", "cin", "mus", "geo", "cie", "art"];
const SIZE = 24;
const TIME = { mim: 60, dib: 60, pro: 60, rap: 20, emo: 30 };              // segundos de las dinámicas
// Segundos para responder las preguntas de opciones: nivel 1, 2 y 3 (y "Más o menos"). Cámbialos a tu gusto.
const TQ = [0, 30, 40, 45], TQ_MAS = 25;
const PTS = [0, 25, 50, 75];                                      // puntos por nivel (1, 2, 3)
const P = PropertiesService.getScriptProperties();

const isT = c => WEDGE.indexOf(c) >= 0;                          // test de los 6 gajos
const isQ = c => isT(c) || c == "mas";                            // preguntas con opciones (4 o 2)
const isF = c => c == "rap" || c == "emo";                        // respuesta libre; la solución sale en el móvil
const isP = c => c == "mim" || c == "dib" || c == "pro";          // palabra privada para quien actúa
const cellCat = i => (i % 4 == 2 ? WEDGE[(i - 2) / 4] : NG[i - Math.floor((i + 1) / 4)]);   // casillas 2,6,10... = gajo
// Banco principal + bancos extra (Banco2, Banco3 y Banco4.gs, si existen)
const bk = (c, l) => {
  let a = (typeof B !== "undefined" && B[c] && B[c][l - 1]) || [];
  [typeof EXTRA !== "undefined" ? EXTRA : null, typeof EXTRA3 !== "undefined" ? EXTRA3 : null, typeof EXTRA4 !== "undefined" ? EXTRA4 : null]
    .forEach(x => { if (x && x[c] && x[c][l - 1]) a = a.concat(x[c][l - 1]); });
  return a;
};
const load = c => { const s = P.getProperty("r" + c); return s ? JSON.parse(s) : null; };
const save = (c, s) => { s.v = (s.v || 0) + 1; P.setProperty("r" + c, JSON.stringify(s)); };

// Dirección pública de la app (para el código QR)
function appUrl() {
  try { return ScriptApp.getService().getUrl(); } catch (e) { return ''; }
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('Gran Tablero Familiar')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// La pantalla central crea la sala con n equipos (de 1 a 6)
function createRoom(n) {
  n = Math.max(1, Math.min(6, +n || 1));
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join("");
  save(c, {
    n: n, cur: 0, ph: "lobby", m: "", u: [],
    t: Array.from({ length: n }, () => ({ n: "", mb: [], j: 0, p: 0, w: [0, 0, 0, 0, 0, 0], pt: [0, 0, 0, 0, 0, 0] }))
  });
  return c;
}

// Un móvil se une: ocupa el primer hueco libre, con nombre de equipo y participantes
function joinRoom(c, name, members) {
  const L = LockService.getScriptLock(); L.waitLock(5000);
  try {
    const s = load(c); if (!s || s.ph != "lobby") return -1;
    const i = s.t.findIndex(t => !t.j); if (i < 0) return -1;
    s.t[i].n = String(name || "Equipo").trim().slice(0, 30) || "Equipo";
    s.t[i].mb = String(members || "").split(/[,\n]/).map(x => x.trim().slice(0, 20)).filter(Boolean).slice(0, 10);
    s.t[i].j = 1; save(c, s); return i;
  } finally { L.releaseLock(); }
}

// Lo que ve cada dispositivo. v = versión que ya tiene (si no ha cambiado, devuelve solo {same:true})
function getState(c, me, v) {
  const s = load(c); if (!s) return null;
  if (v === s.v) return { same: true, now: Date.now() };
  let card = null, pv = null;
  if (s.card) {
    const k = s.card, it = bk(k.c, k.l)[k.i], res = s.ph == "res", show = s.ph == "card" || res;
    card = { c: k.c, l: k.l, w: k.w, pf: k.pf, rv: k.rv, dl: k.dl };
    if (isQ(k.c) && show) {                                   // test: pregunta y opciones, solo cuando toca
      const a = it.split("|"); card.q = a[0]; card.o = k.o.map(j => a[1 + j]);
      if (res) card.rc = k.o.indexOf(0);
    }
    if (isF(k.c) && k.rv) card.q = it.split("|")[0];           // rápidas y emojis: salen al empezar
    if (k.c == "pro" && k.rv) card.fb = it.split(":")[1];      // palabras prohibidas visibles en el tablero
    if (res && !isQ(k.c)) card.rw = isF(k.c) ? it.split("|")[1] : k.c == "pro" ? it.split(":")[0] : it;
    if (me == s.cur && k.rv && !isQ(k.c))                      // contenido privado: solo móvil del equipo que juega
      pv = k.c == "pro" ? { w: it.split(":")[0], f: it.split(":")[1] } : isF(k.c) ? { a: it.split("|")[1] } : { w: it };
  }
  return { v: s.v, now: Date.now(), ph: s.ph, cur: s.cur, m: s.m, d: s.d, r: s.r, win: s.win, rk: s.rk, t: s.t, card: card, pv: pv };
}

// Saca una carta sin repetir dentro de la partida (s.u guarda las ya usadas)
function pick(s, cat, l, gajo) {
  const arr = bk(cat, l), key = i => cat + l + "-" + i;
  let free = arr.map((_, i) => i).filter(i => s.u.indexOf(key(i)) < 0);
  if (!free.length) { s.u = s.u.filter(x => x.indexOf(cat + l + "-") != 0); free = arr.map((_, i) => i); }
  const i = free[Math.floor(Math.random() * free.length)]; s.u.push(key(i));
  const p = s.t[s.cur];
  // Mímica, dibujo y prohibidas: se elige al azar quién del equipo actúa
  const pf = (isP(cat) && p.mb.length) ? p.mb[Math.floor(Math.random() * p.mb.length)] : "";
  s.card = { c: cat, l: l, i: i, w: gajo ? 1 : 0, o: (cat == "mas" ? [0, 1] : [0, 1, 2, 3]).sort(() => Math.random() - .5), rv: 0, pf: pf };
  s.ph = "ann";
}

// Clasificación: por gajos y luego por puntos (si w >= 0, ese equipo va el primero)
function order(s, w) {
  const sc = t => t.w.reduce((a, b) => a + b, 0) * 1000 + t.pt.reduce((a, b) => a + b, 0);
  return s.t.map((t, i) => i).sort((a, b) => (b == w) - (a == w) || sc(s.t[b]) - sc(s.t[a]));
}
function finish(s, w) { s.ph = "end"; s.win = s.t[w].n; s.card = null; s.rk = order(s, w); }

// Acciones: start, roll, buy, ready, reveal, ans, judge, timeout, next, go
// Devuelve el estado actualizado para quien actúa (ahorra una consulta extra)
function act(c, me, a, x) {
  const L = LockService.getScriptLock(); L.waitLock(5000);
  try {
    const s = load(c); if (!s) return null;
    const p = s.t[s.cur], mine = me == s.cur, k = s.card;
    if (a == "start" && s.ph == "lobby") {
      s.t = s.t.filter(t => t.j); if (s.t.length < 1) return getState(c, me, -1);   // vale con un solo equipo (modo prueba)
      s.n = s.t.length; s.ph = "roll"; s.m = "¡Empieza el juego!";
    } else if (mine && a == "roll" && s.ph == "roll") {
      s.d = 1 + Math.floor(Math.random() * 6);
      p.p = (p.p + s.d) % SIZE;
      const cat = cellCat(p.p), g = p.p % 4 == 2 && !p.w[WEDGE.indexOf(cat)];   // casilla de gajo pendiente → nivel 3
      const r = Math.random(), l = g ? 3 : (r < .2 ? 1 : r < .7 ? 2 : 3);       // casillas normales: 20 % / 50 % / 30 %
      s.m = p.n + " saca un " + s.d;
      pick(s, cat, l, g);
    } else if (mine && a == "buy" && s.ph == "roll" && p.pt[x] >= 100 && !p.w[x]) {
      p.pt[x] -= 100; s.m = p.n + " compra una pregunta de gajo"; s.d = 0;
      pick(s, WEDGE[x], 3, true);
    } else if ((mine || me == -1) && a == "ready" && s.ph == "ann") {
      s.ph = "card";
      if (isQ(k.c)) k.dl = Date.now() + (k.c == "mas" ? TQ_MAS : TQ[k.l]) * 1000;   // tiempo límite en las de opciones
    } else if (mine && a == "reveal" && s.ph == "card" && !isQ(k.c) && !k.rv) {
      k.rv = 1; k.dl = Date.now() + TIME[k.c] * 1000;
    } else if (a == "timeout" && s.ph == "card" && isQ(k.c) && Date.now() >= k.dl - 400) {
      s.r = { ok: false };
      s.m = "⏰ ¡Tiempo! " + p.n + " no responde a tiempo. Pasa el turno.";
      s.ph = "res";
    } else if (mine && s.ph == "card" && (isQ(k.c) ? a == "ans" : a == "judge" && k.rv)) {
      const late = isQ(k.c) && Date.now() > k.dl + 2500;               // respuesta fuera de tiempo
      const ok = !late && (isQ(k.c) ? k.o[x] == 0 : !!x), wi = WEDGE.indexOf(k.c);
      let gain = "¡Bien hecho!";
      if (ok) {
        if (k.w) { p.w[wi] = 1; gain = "¡Gajo conseguido!"; }
        else if (wi >= 0) { p.pt[wi] += PTS[k.l]; gain = "+" + PTS[k.l] + " puntos"; }
      }
      s.r = { ok: ok };
      s.m = ok ? "✅ " + p.n + ": " + gain + " Vuelve a tirar." : (late ? "⏰ ¡Tiempo! " + p.n + " no llega a tiempo. Pasa el turno." : "❌ " + p.n + " falla. Pasa el turno.");
      s.ph = "res";
      if (ok && k.w && p.w.every(Boolean)) finish(s, s.cur);
    } else if (a == "next" && s.ph == "res") {
      const ok = s.r.ok; s.card = null; s.r = null; s.d = 0; s.m = "";
      if (ok) s.ph = "roll";                                             // acierta: vuelve a tirar
      else {
        s.cur = (s.cur + 1) % s.n;                                       // falla: cambio de turno
        if (s.n > 1) { s.ph = "rank"; s.rk = order(s, -1); } else s.ph = "roll";   // con varios equipos, sale la clasificación
      }
    } else if (a == "go" && s.ph == "rank") {
      s.ph = "roll";
    } else return getState(c, me, -1);
    save(c, s);
    return getState(c, me, -1);
  } finally { L.releaseLock(); }
}
