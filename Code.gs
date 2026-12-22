/** TABLERO FAMILIAR MULTIJUGADOR (servidor)
 *  Archivos del proyecto: Code.gs (este), Banco.gs … Banco5.gs (preguntas) e Index.html (pantalla).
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
// Fichas entre las que puede elegir cada equipo (no se pueden repetir en una sala)
const TOK = ["🐶", "🐱", "🦊", "🐼", "🦁", "🐸", "🐙", "🦄", "🚀", "⚽", "🎩", "🍕"];
// MODO OCA: casillas del camino según la duración elegida (corta / normal / larga)
const CATN = { geo: "🌍", cie: "🔬", art: "🎨", cin: "🎬", mus: "🎵", dep: "⚽" };
const RACHA = 5, CM_MAX = 2;             // comodín: cada 5 aciertos seguidos se gana otro, y como mucho se guardan 2
const FAM_PROB = 0.12;
const FQ_TEAM = 5, FQ_MAX = 60;           // preguntas de la familia: máximo por equipo (desde el móvil) y en total (incluye las del lote cargado)                    // probabilidad de que una casilla normal saque una pregunta de la familia (si las hay)
// VETO: quien acierta una pregunta de la familia gana un veto (máximo 1). Se usa en la pantalla de clasificación, justo antes de que juegue otro equipo: pierde ese turno.
// No se puede vetar al mismo equipo dos turnos seguidos.
const na = s => s.t.filter(t => !t.out).length;                 // equipos que siguen en la partida (los que abandonan se marcan con out)
const nextCur = (s, from) => { for (let k = 1; k <= s.t.length; k++) { const j = (from + k) % s.t.length; if (!s.t[j].out) return j; } return from; };
function isLeader(s, i) {
  if (na(s) < 2) return false;
  if (s.mode == "oca") { const mx = Math.max.apply(null, s.t.map(t => t.p)); return s.t[i].p == mx && mx > 0; }
  const w = t => t.w.reduce((a, b) => a + b, 0), mx = Math.max.apply(null, s.t.map(w)), wi = w(s.t[i]);
  return wi > 0 && (wi == mx || wi >= (s.goal || 6) - 1);
}
function canVeto(s, me) {
  return me >= 0 && me < s.t.length && me != s.cur && (s.ph == "rank" || s.ph == "vet") && (s.t[me].vt || 0) > 0 && s.lv !== s.cur;
}
const VETO_WIN = 8000;                       // ms que el equipo que va a jugar tiene que esperar para pulsar «Continuar» si alguien puede vetar
const vwin = s => (s.ph == "rank" || s.ph == "vet") && s.lv !== s.cur && s.t.some((t, i) => i != s.cur && (t.vt || 0) > 0);
// RONDA DE TODOS: cada cierto número de cambios de turno, todos los equipos responden a la vez desde el móvil y cuenta la rapidez
const ALL_T = 30, ALL_PRE = 3;          // segundos para responder y cuenta atrás (empieza cuando todos los equipos pulsan «Listos»)
const ALL_PTS = [50, 30, 15];           // clásico: puntos para el 1.º, 2.º y resto de aciertos
const ALL_ADV = [3, 2, 1];              // Oca: casillas que avanzan el 1.º, 2.º y resto de aciertos
const allEvery = s => Math.max(6, 2 * na(s));
// Si se desactivan las pruebas de actuar (mímica, dibujo, palabras prohibidas) esas casillas sacan un test
const NOACT = { mim: "cin", dib: "art", pro: "mus" };
// DUELO: dos casillas ⚔️ del tablero. El equipo que cae elige un gajo que le falta; se sortea un rival; los dos contestan a la vez y gana el que acierta (si aciertan los dos, el más rápido)
const DUEL_P = 0.10, DUEL_SPIN = 7000;   // probabilidad de duelo al caer en una casilla normal de temática (no dorada) y duración del sorteo del rival (ms)
const DUEL_T = 25, DUEL_PRE = 3, DUEL_NEXT = 6, DUEL_MID = 5, DUEL_ROUNDS = 6;   // como una tanda de penaltis: preguntas de nivel 1, 2 y 3 (y 3 hasta el final) hasta que uno falle y el otro no
const duelOn = s => s.mode != "oca" && s.du !== 0 && na(s) > 1;
const DEF_LEVEL = 2;                    // nivel de la pregunta al caer en TU casilla de gajo ya conseguido: si fallas, pierdes ese gajo
const OCA_LEN = { 3: 45, 4: 63, 6: 90 };
const OCA_CATS = ["geo", "cin", "mim", "cie", "mus", "pro", "art", "dep", "mas", "dib", "emo", "rap"];   // categorías que se repiten a lo largo del camino
const OCA_BACK = [0, 4, 3, 2];          // casillas que retrocede quien falla una pregunta de nivel 1, 2 o 3 (más fácil = retrocede más)
const OCA_FINAL_BACK = 2;               // si falla la pregunta de la meta
const OCA_CALAVERA = 8;                 // casillas que retrocede la calavera
const ocaCat = i => OCA_CATS[(Math.max(1, i) - 1) % OCA_CATS.length];
const ocaLevel = (i, len) => (i < len / 3 ? 1 : i < 2 * len / 3 ? 2 : 3);       // más difícil según se acerca la meta
const ocaSpecial = (i, len) => (i > 0 && i < len ? (i % 9 == 0 ? "oca" : i == len - 6 ? "calavera" : i % 13 == 0 ? "dados" : null) : null);
const P = PropertiesService.getScriptProperties();

const isT = c => WEDGE.indexOf(c) >= 0;                          // test de los 6 gajos
const isQ = c => isT(c) || c == "mas" || c == "fam";                            // preguntas con opciones (4 o 2)
const isF = c => c == "rap" || c == "emo";                        // respuesta libre; la solución sale en el móvil
const isP = c => c == "mim" || c == "dib" || c == "pro";          // palabra privada para quien actúa
const cellCat = i => (i % 4 == 2 ? WEDGE[(i - 2) / 4] : NG[i - Math.floor((i + 1) / 4)]);   // casillas 2,6,10... = gajo
// Banco principal + bancos extra (Banco2, Banco3, Banco4 y Banco5.gs, si existen)
// Categorías de test: los niveles están desplazados para subir la dificultad (ver Banco6.gs):
//   nivel 1 = antiguo nivel 2 · nivel 2 = antiguo nivel 3 + extra de nivel 2 · nivel 3 = solo preguntas difíciles de Banco6
const SHIFT = ["geo", "cie", "art", "cin", "mus", "dep", "mas"];
const rawBk = (c, l) => {
  let a = (typeof B !== "undefined" && B[c] && B[c][l - 1]) || [];
  [typeof EXTRA !== "undefined" ? EXTRA : null, typeof EXTRA3 !== "undefined" ? EXTRA3 : null, typeof EXTRA4 !== "undefined" ? EXTRA4 : null, typeof EXTRA5 !== "undefined" ? EXTRA5 : null]
    .forEach(x => { if (x && x[c] && x[c][l - 1]) a = a.concat(x[c][l - 1]); });
  return a;
};
const bk0 = (c, l) => {
  if (SHIFT.indexOf(c) < 0 || typeof EXTRA6 === "undefined" || !EXTRA6[c]) return rawBk(c, l);
  const x = EXTRA6[c];
  if (l == 1) return rawBk(c, 2).concat(x[0] || []);
  if (l == 2) return rawBk(c, 3).concat(x[1] || []);
  return (x[2] || []).concat((typeof EXTRA7 !== "undefined" && EXTRA7[c]) || []);
};
// Banco final: suma Banco8 y Banco9 (EXTRA8/EXTRA9) y quita las repetidas (mismo enunciado o palabra en la misma categoría; se queda la del nivel más bajo)
const normQ = (c, x) => { let t = c == "mas" ? String(x) : String(x).split("|")[0]; if (c == "pro") t = t.split(":")[0]; return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s.,;:¿?¡!"“”'’()\-–]+/g, " ").trim(); };
// Rápidas: fuera las cuentas y las preguntas demasiado fáciles (quedan las de «Nombra N…» y poco más)
const RAP_FACIL = /^¿(Cuánto|Cuántos|Cuántas|Qué mes|De qué color|Cuál es la capital de Francia|Cuál es la raíz)/;
const bkCache = {};
const bk = (c, l) => {
  if (!bkCache[c]) {
    const seen = {};
    bkCache[c] = [1, 2, 3].map(L => bk0(c, L).concat((typeof EXTRA8 !== "undefined" && EXTRA8[c] && EXTRA8[c][L - 1]) || [], (typeof EXTRA9 !== "undefined" && EXTRA9[c] && EXTRA9[c][L - 1]) || [], (typeof EXTRA10 !== "undefined" && EXTRA10[c] && EXTRA10[c][L - 1]) || [], (typeof EXTRA11 !== "undefined" && EXTRA11[c] && EXTRA11[c][L - 1]) || []).filter(x => c != "rap" || !RAP_FACIL.test(String(x))).filter(x => { const k = normQ(c, x); if (seen[k]) return false; seen[k] = 1; return true; }));
  }
  return bkCache[c][l - 1];
};
const load = c => { const s = P.getProperty("r" + c); return s ? JSON.parse(s) : null; };
const save = (c, s) => { s.v = (s.v || 0) + 1; s.ts = Date.now(); P.setProperty("r" + c, JSON.stringify(s)); };

// Dirección pública de la app (para el código QR)
function appUrl() {
  try { return ScriptApp.getService().getUrl(); } catch (e) { return ''; }
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('Gran Tablero Familiar')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function newStats(n) { return Array.from({ length: n }, () => ({ n: 0, k: 0, b: 0, c: {}, dw: 0, vu: 0 })); }
// Estadísticas para la pantalla final
function rec(s, ti, k, ok, ms) {
  if (!s.st) { s.st = newStats(s.n); s.sm = { f: null, m: null }; }
  const e = s.st[ti]; if (!e) return;
  e.n++; if (ok) e.k++;
  const c = e.c[k.c] = e.c[k.c] || [0, 0]; c[1]++; if (ok) c[0]++;
  if (ok && s.t[ti].sk > e.b) e.b = s.t[ti].sk;
  if (ok && ms > 0 && (!s.sm.f || ms < s.sm.f.ms)) s.sm.f = { ms: ms, t: ti, c: k.c };
  if (!ok && isQ(k.c) && k.c != "mas") {                              // la pregunta difícil que se escapó
    const it = (k.c == "fam" ? s.fq[k.i] : bk(k.c, k.l)[k.i]) || "", a = it.split("|");
    if (!s.sm.m || k.l >= s.sm.m.l) s.sm.m = { q: a[0], a: a[1], l: k.l };
  }
}
// Pregunta de la familia en lugar de una normal (si el anfitrión ha escrito alguna y quedan sin usar)
function famTry(s) {
  if (!s.fq || !s.fq.length || Math.random() > FAM_PROB) return false;
  const free = s.fq.map((_, i) => i).filter(i => s.u.indexOf("fam-" + i) < 0);
  if (!free.length) return false;
  const i = free[Math.floor(Math.random() * free.length)]; s.u.push("fam-" + i);
  s.card = { c: "fam", l: 2, i: i, w: 0, o: [0, 1, 2, 3].sort(() => Math.random() - .5), rv: 0, pf: "" };
  s.ph = "ann"; return true;
}

// La pantalla central crea la sala con n equipos (de 1 a 6)
// mode: "gajos" (clásico) u "oca" (llegar a la meta). goal: 3, 4 o 6 → gajos necesarios, o duración del camino en el modo Oca
function createRoom(n, goal, mode) {
  n = Math.max(1, Math.min(6, +n || 1));
  mode = mode == "oca" ? "oca" : "gajos";
  goal = mode == "oca" ? (OCA_LEN[+goal] || OCA_LEN[4]) : ([3, 4, 6].indexOf(+goal) >= 0 ? +goal : 4);
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join("");
  save(c, {
    n: n, goal: goal, mode: mode, cur: 0, ph: "lobby", m: "", u: [], fq: [], fqa: [], lote: "", st: newStats(n), sm: { f: null, m: null },
    t: Array.from({ length: n }, () => ({ n: "", mb: [], k: "", j: 0, p: 0, w: [0, 0, 0, 0, 0, 0], pt: [0, 0, 0, 0, 0, 0], cm: 1, sk: 0, vt: 0 }))
  });
  return c;
}

// Un móvil se une: ocupa el primer hueco libre, con nombre de equipo y participantes
function joinRoom(c, name, members, tok) {
  const L = LockService.getScriptLock(); L.waitLock(5000);
  try {
    const s = load(c); if (!s || s.ph != "lobby") return -1;
    const i = s.t.findIndex(t => !t.j); if (i < 0) return -1;
    const taken = s.t.filter(t => t.j).map(t => t.k);                  // fichas ya cogidas: no se pueden repetir
    if (tok && TOK.indexOf(tok) >= 0) { if (taken.indexOf(tok) >= 0) return -2; }
    else tok = TOK.filter(x => taken.indexOf(x) < 0)[0];
    s.t[i].k = tok;
    s.t[i].n = String(name || "Equipo").trim().slice(0, 30) || "Equipo";
    s.t[i].mb = String(members || "").split(/[,\n]/).map(x => x.trim().slice(0, 20)).filter(Boolean).slice(0, 10);
    s.t[i].j = 1; save(c, s); return i;
  } finally { L.releaseLock(); }
}

// Datos de una sala que aún no ha empezado (modo y fichas cogidas), para el formulario de los móviles
function roomInfo(c) {
  const s = load(c); if (!s || s.ph != "lobby") return null;
  return { mode: s.mode || "gajos", goal: s.goal, taken: s.t.filter(t => t.j).map(t => t.k), free: s.t.filter(t => !t.j).length, tokens: TOK };
}

// Lo que ve cada dispositivo. v = versión que ya tiene (si no ha cambiado, devuelve solo {same:true})
function getState(c, me, v) {
  const s = load(c); if (!s) return null;
  if (v === s.v) return { same: true, now: Date.now() };
  let card = null, pv = null;
  if (s.card) {
    const k = s.card, it = k.c == "fam" ? s.fq[k.i] : bk(k.c, k.l)[k.i], res = s.ph == "res", show = s.ph == "card" || res;
    card = { c: k.c, l: k.l, w: k.w, d: k.d ? 1 : 0, b: k.b ? 1 : 0, pf: k.pf, rv: k.rv, dl: k.dl, f: k.x ? 1 : 0 };
    if (isQ(k.c) && show) {                                   // test: pregunta y opciones, solo cuando toca
      const a = it.split("|"); card.q = a[0];
      card.o = k.o.map((j, pos) => (k.x && !res && k.x.indexOf(pos) >= 0) ? null : a[1 + j]);   // comodín 50/50: dos opciones ocultas
      if (res) card.rc = k.o.indexOf(0);
    }
    if (isF(k.c) && k.rv) card.q = it.split("|")[0];           // rápidas y emojis: salen al empezar
    if (k.c == "pro" && k.rv) card.fb = it.split(":")[1];      // palabras prohibidas visibles en el tablero
    if (res && !isQ(k.c)) card.rw = isF(k.c) ? it.split("|")[1] : k.c == "pro" ? it.split(":")[0] : it;
    if (me == s.cur && k.rv && !isQ(k.c))                      // contenido privado: solo móvil del equipo que juega
      pv = k.c == "pro" ? { w: it.split(":")[0], f: it.split(":")[1] } : isF(k.c) ? { a: it.split("|")[1] } : { w: it };
    else if (me >= 0 && me != s.cur && k.rv && (isP(k.c) || isF(k.c)))      // los OTROS equipos ven la palabra/respuesta para poder comprobar si se acierta (nunca la pantalla central ni el equipo que juega)
      pv = isF(k.c) ? { o: 1, a: it.split("|")[1] } : { o: 1, w: k.c == "pro" ? it.split(":")[0] : it, f: k.c == "pro" ? it.split(":")[1] : "" };
  }
  let al = null;
  if (s.al) {
    const a = s.al, it = bk(a.c, a.l)[a.i].split("|");
    al = { c: a.c, l: a.l, t0: a.t0, dl: a.dl, rdy: Object.keys(a.rdy || {}).map(Number), mr: me >= 0 && !!(a.rdy || {})[me], done: a.done, ansd: Object.keys(a.a).map(Number), mine: me >= 0 && a.a[me] ? a.a[me].r : null, res: a.done ? a.res : null };
    if ((a.t0 && Date.now() >= a.t0) || a.done) { al.q = it[0]; al.o = a.o.map(j => it[1 + j]); if (a.done) al.rc = a.o.indexOf(0); }
  }
  let du = null;
  if (s.dq) {
    const d = s.dq, now = Date.now();
    du = { ch: d.ch, rv: d.rv, cand: d.cand || [], sp0: d.sp0 || 0, sp1: d.sp1 || 0, w: d.w, rd: d.rd, l: d.l || 1, nr: DUEL_ROUNDS, rdy: Object.keys(d.rdy).map(Number), mr: me >= 0 && !!d.rdy[me], ask: d.ord ? d.ord[d.sq] : d.ch, sq: d.sq || 0, pv: d.pv || null, t0: d.t0, dl: d.dl, done: d.done, win: d.win, kind: d.kind, fin: d.fin, note: d.note || "", ansd: Object.keys(d.a).map(Number), mine: me >= 0 && d.a[me] ? d.a[me].r : null, res: d.done ? d.res : null };
    if (d.w >= 0 && ((d.t0 && now >= d.t0) || d.done)) { const it = bk(WEDGE[d.w], d.l)[d.qi].split("|"); du.q = it[0]; du.o = d.o.map(j => it[1 + j]); if (d.done) du.rc = d.o.indexOf(0); }
  }
  return { v: s.v, now: Date.now(), ac: s.ac === 0 ? 0 : 1, th: s.th === 0 ? 0 : 1, md: s.md === 0 ? 0 : 1, rt: s.rt || 0, du: duelOn(s) ? 1 : 0, dsw: s.du === 0 ? 0 : 1, dq: du, al: al, goal: s.goal || 6, mode: s.mode || "gajos", sp: s.sp || null, mv: s.mv || null, mvt: s.mvt, ph: s.ph, cur: s.cur, m: s.m, d: s.d, r: s.r, win: s.win, rk: s.rk, t: s.t, card: card, pv: pv, vk: canVeto(s, me) ? 1 : 0, vwin: vwin(s) ? 1 : 0, ts: s.ts || 0, vet: s.ph == "vet" ? (s.vet || null) : null, fqn: (s.fq || []).length, lote: s.lote || "", fqm: (me >= 0 && s.ph == "lobby") ? (s.fq || []).map((q, i) => (s.fqa || [])[i] === me ? { i: i, q: q } : null).filter(Boolean) : null, st: s.ph == "end" && s.st ? { t: s.st, f: s.sm && s.sm.f, m: s.sm && s.sm.m } : null };
}

// Saca una carta sin repetir dentro de la partida (s.u guarda las ya usadas)
function pick(s, cat, l, gajo, nofam) {
  if (s.ac === 0 && NOACT[cat]) cat = NOACT[cat];
  if (!gajo && !nofam && famTry(s)) return;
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

// Suma puntos en una categoría; si ya tiene ese gajo, en la que más puntos lleve entre las que le faltan
function addPts(p, wi, n) {
  let w = wi;
  if (wi < 0 || p.w[wi]) { w = -1; let b = -1; p.pt.forEach((v, i) => { if (!p.w[i] && (w < 0 || v > b)) { w = i; b = v; } }); }
  if (w >= 0) p.pt[w] += n;
  return w;
}
// DUELO
function duelQuestion(s) {
  const d = s.dq, cat = WEDGE[d.w], l = Math.min(3, d.rd), arr = bk(cat, l), key = i => cat + l + "-" + i;
  let free = arr.map((_, i) => i).filter(i => s.u.indexOf(key(i)) < 0);
  if (!free.length) { s.u = s.u.filter(x => x.indexOf(cat + l + "-") != 0); free = arr.map((_, i) => i); }
  d.qi = free[Math.floor(Math.random() * free.length)]; s.u.push(key(d.qi));
  d.l = l; d.o = [0, 1, 2, 3].sort(() => Math.random() - .5); d.a = {}; d.rdy = {}; d.t0 = 0; d.dl = 0;
}
function duelTry(s, p) {                                   // casillas normales de las 6 temáticas (no doradas, no de mímica/dibujo…): a veces salta un duelo por el gajo de esa temática
  if (!duelOn(s) || p.p % 4 == 2) return false;
  const w = WEDGE.indexOf(cellCat(p.p));
  if (w < 0 || Math.random() >= DUEL_P) return false;
  return startDuel(s, w);
}
function startDuel(s, w) {
  const goal = s.goal || 6, cnt = t => t.w.reduce((q, z) => q + z, 0), ch = s.t[s.cur];
  if (!ch.w[w] && cnt(ch) + 1 >= goal) return false;       // el último gajo siempre se gana en su casilla dorada, nunca en un duelo
  const cand = s.t.map((_, i) => i).filter(i => i != s.cur && !s.t[i].out && (ch.w[w] ? (!s.t[i].w[w] && cnt(s.t[i]) + 1 < goal) : (s.t[i].w[w] || cnt(s.t[i]) + 1 < goal)));
  if (!cand.length) return false;                          // nunca dos equipos con ese gajo; si no hay rival válido, pregunta normal
  const now = Date.now();
  s.dq = { ch: s.cur, rv: cand[Math.floor(Math.random() * cand.length)], cand: cand, w: w, rd: 1, sq: 0, ord: [], rr: [], pv: null, rdy: {}, a: {}, t0: 0, dl: 0, done: 0, win: -1, kind: "", note: "", fin: -1, res: null, sp0: now, sp1: now + (cand.length > 1 ? DUEL_SPIN : 2500) };
  s.ph = "duel"; s.card = null; s.r = null; s.sp = null; s.mv = null;
  s.dq.ord = [s.dq.ch, s.dq.rv];                        // tanda de penaltis: primero contesta uno y luego el otro, cada uno con su pregunta; en cada ronda empieza el contrario
  duelQuestion(s);
  s.m = "⚔️ ¡DUELO! " + s.t[s.dq.ch].n + " vs " + s.t[s.dq.rv].n + " por el gajo " + CATN[WEDGE[w]];
  return true;
}
function duelEnd(s, win, kind, msg) {
  const d = s.dq; d.done = 1; d.win = win; d.kind = kind; s.m = msg;
  if (win >= 0 && s.st && s.st[win]) s.st[win].dw = (s.st[win].dw || 0) + 1;      // premio «Gladiadores»
  const goal = s.goal || 6;
  [d.ch, d.rv].forEach(i => { if (s.t[i].w.reduce((q, z) => q + z, 0) >= goal) d.fin = i; });
}
function resolveSub(s) {                                   // un equipo ha respondido (o se le ha acabado el tiempo)
  const d = s.dq, t = d.ord[d.sq], x = d.a[t], ok = !!x && d.o[x.r] == 0;
  d.rr[d.sq] = { t: t, r: x ? x.r : -1, ok: ok, ms: x ? x.ms : 0 };
  if (d.sq == 0) {                                         // ahora le toca al otro, con otra pregunta del mismo nivel
    const sol = bk(WEDGE[d.w], d.l)[d.qi].split("|")[1], nx = d.ord[1];
    d.sq = 1; d.pv = { t: t, ok: ok };
    d.note = (ok ? "✅ ¡" + s.t[t].n + " acierta!" : "❌ " + s.t[t].n + " falla (era «" + sol + "»).") + " Ahora contesta " + s.t[nx].n + " con otra pregunta.";
    duelQuestion(s); d.t0 = Date.now() + DUEL_MID * 1000; d.dl = d.t0 + DUEL_T * 1000;
    s.m = "⚔️ Turno de " + s.t[nx].n; return;
  }
  resolveDuel(s);
}
function resolveDuel(s) {
  const d = s.dq, ch = s.t[d.ch], rv = s.t[d.rv], w = d.w, g = CATN[WEDGE[w]];
  const rows = [d.ch, d.rv].map(i => d.rr.filter(r => r.t == i)[0] || { t: i, r: -1, ok: false, ms: 0 });
  d.res = rows;
  const A = rows[0], B = rows[1];
  let winner = -1;
  if (A.ok && !B.ok) winner = d.ch; else if (B.ok && !A.ok) winner = d.rv;      // gana quien acierta cuando el otro falla (si los dos aciertan o fallan, sigue la tanda)
  if (winner < 0) {
    if (d.rd >= DUEL_ROUNDS) { duelEnd(s, -1, "draw", "⚔️ Tras " + DUEL_ROUNDS + " rondas siguen igualados: el duelo queda en tablas y todo sigue igual"); return; }
    d.rd++; d.sq = 0; d.ord = [d.ord[1], d.ord[0]]; d.rr = []; d.pv = null;     // nueva ronda: empieza el otro equipo
    d.note = (A.ok && B.ok ? "✅ ¡Los dos aciertan! Sube el nivel." : "❌ Los dos fallan. Otra ronda.") + " Ronda " + d.rd + " de " + DUEL_ROUNDS + ": empieza " + s.t[d.ord[0]].n;
    duelQuestion(s); d.t0 = Date.now() + DUEL_NEXT * 1000; d.dl = d.t0 + DUEL_T * 1000;     // la siguiente pregunta empieza sola
    s.m = "⚔️ Siguen igualados: ¡ronda " + d.rd + "!"; return;
  }
  const wn = winner == d.ch ? ch : rv, lo = winner == d.ch ? rv : ch;
  if (wn.w[w]) duelEnd(s, winner, "hold", "⚔️ ¡" + wn.n + " gana el duelo y conserva el gajo " + g + "!");
  else if (lo.w[w]) { lo.w[w] = 0; wn.w[w] = 1; duelEnd(s, winner, "steal", "⚔️ ¡" + wn.n + " gana el duelo y le quita el gajo " + g + " a " + lo.n + "!"); }
  else { wn.w[w] = 1; duelEnd(s, winner, "gain", "⚔️ ¡" + wn.n + " gana el duelo y se lleva el gajo " + g + "!"); }
}

// RONDA DE TODOS
function startAll(s) {
  const cat = WEDGE[Math.floor(Math.random() * WEDGE.length)], l = 2, arr = bk(cat, l), key = i => cat + l + "-" + i;
  let free = arr.map((_, i) => i).filter(i => s.u.indexOf(key(i)) < 0);
  if (!free.length) { s.u = s.u.filter(x => x.indexOf(cat + l + "-") != 0); free = arr.map((_, i) => i); }
  const i = free[Math.floor(Math.random() * free.length)]; s.u.push(key(i));
  s.al = { c: cat, l: l, i: i, o: [0, 1, 2, 3].sort(() => Math.random() - .5), t0: 0, dl: 0, rdy: {}, a: {}, done: 0, res: null };
  s.rd = 0; s.ph = "all"; s.card = null; s.r = null; s.d = 0; s.sp = null; s.mv = null; s.m = "⚡ ¡Ronda de todos!";
}
function beginAll(s) { const t0 = Date.now() + ALL_PRE * 1000; s.al.t0 = t0; s.al.dl = t0 + ALL_T * 1000; }
function resolveAll(s) {
  const a = s.al, oca = s.mode == "oca";
  const rows = s.t.map((t, i) => { const x = a.a[i], ok = !!x && a.o[x.r] == 0; return { t: i, r: x ? x.r : -1, ok: ok, ms: x ? x.ms : 0, g: 0 }; }).filter(r => !s.t[r.t].out);
  const good = rows.filter(r => r.ok).sort((p, q) => p.ms - q.ms);
  good.forEach((r, j) => {
    r.g = (oca ? ALL_ADV : ALL_PTS)[Math.min(j, 2)];
    const p = s.t[r.t];
    if (oca) p.p = Math.min(p.p + r.g, s.goal - 1); else addPts(p, WEDGE.indexOf(a.c), r.g);
  });
  rows.forEach(r => rec(s, r.t, a, r.ok, r.ok ? r.ms : 0));
  a.res = good.concat(rows.filter(r => !r.ok)); a.done = 1;
  s.m = good.length ? "⚡ " + s.t[good[0].t].n + " ha sido la más rápida" : "⚡ Nadie ha acertado";
}

// Clasificación: por gajos y luego por puntos (si w >= 0, ese equipo va el primero)
function order(s, w) {
  const sc = t => s.mode == "oca" ? t.p : t.w.reduce((a, b) => a + b, 0) * 1000 + t.pt.reduce((a, b) => a + b, 0);
  return s.t.map((t, i) => i).filter(i => !s.t[i].out).sort((a, b) => (b == w) - (a == w) || sc(s.t[b]) - sc(s.t[a]));
}
// Un equipo abandona (o el anfitrión lo reincorpora). Sale del reparto de turnos, de la clasificación y de las rondas; si le tocaba, pasa al siguiente.
function leaveTeam(s, i) {
  const t = s.t[i]; if (!t || t.out || s.ph == "lobby" || s.ph == "end") return;
  t.out = 1; t.vt = 0;
  if (!na(s)) { s.m = "Todos los equipos han abandonado"; return; }
  const was = s.ph;
  if (was == "duel" && s.dq && (s.dq.ch == i || s.dq.rv == i)) {         // duelo cancelado
    const ch = s.dq.ch; s.dq = null; s.card = null; s.m = "⚔️ Duelo cancelado: " + t.n + " abandona";
    if (ch == i) s.cur = nextCur(s, i);
    s.ph = "roll"; return;
  }
  if (was == "all" && s.al) {
    if (!s.al.done && !s.al.t0 && s.t.every((x, j) => x.out || s.al.rdy[j])) beginAll(s);
    else if (!s.al.done && s.al.t0 && s.t.every((x, j) => x.out || s.al.a[j])) resolveAll(s);
    return;
  }
  if (i == s.cur) {
    s.cur = nextCur(s, i);
    if (was == "rank" || was == "vet") { if (was == "rank") s.rk = order(s, -1); return; }
    s.card = null; s.r = null; s.d = 0; s.sp = null; s.mv = null; s.dq = null; s.ph = "roll"; s.m = t.n + " abandona la partida";
    return;
  }
  if (was == "rank") s.rk = order(s, -1);
}
function finish(s, w) { s.ph = "end"; s.win = s.t[w].n; s.card = null; s.rk = order(s, w); }

// Modo Oca: la pregunta de cada casilla (o la pregunta final de la meta)
function pickOca(s, fin) {
  const p = s.t[s.cur], i = fin ? Math.max(1, s.goal - 1) : p.p;
  pick(s, ocaCat(i), fin ? 3 : ocaLevel(i, s.goal), fin);
}
// Modo Oca: casillas especiales (sin pregunta). Devuelve en s.sp lo que ha pasado; s.r.ok indica si vuelve a tirar
function ocaApply(s, p, sp) {
  s.ph = "spc"; s.r = { ok: true };
  if (sp == "oca") {
    const nx = p.p + 9 < s.goal ? p.p + 9 : 0;
    s.sp = { t: "oca", m: nx ? "🪿 ¡De oca a oca y tiro porque me toca! Salta a la casilla " + nx + " y vuelve a tirar." : "🪿 ¡Oca! Vuelve a tirar." };
    if (nx) p.p = nx;
  } else if (sp == "dados") {
    s.sp = { t: "dados", m: "🎲 ¡Casilla de dados! Vuelve a tirar." };
  } else {
    p.p = Math.max(0, p.p - OCA_CALAVERA); p.sk = 0; s.r = { ok: false };
    s.sp = { t: "calavera", m: "💀 ¡Calavera! Retrocede " + OCA_CALAVERA + " casillas y pasa el turno." };
  }
}

// Acciones: start, roll, buy, ready, reveal, fifty, skip, ans, judge, timeout, next, go, rematch
// Devuelve el estado actualizado para quien actúa (ahorra una consulta extra)
function act(c, me, a, x) {
  const L = LockService.getScriptLock(); L.waitLock(5000);
  try {
    const s = load(c); if (!s) return null;
    if (me >= 0 && s.t[me] && s.t[me].out) return getState(c, me, -1);   // un equipo que ha abandonado ya no puede actuar
    const p = s.t[s.cur], mine = me == s.cur, k = s.card, oca = s.mode == "oca";
    if (a == "start" && s.ph == "lobby") {
      if (s.lote && typeof onFamQ === "function") (s.fq || []).forEach((q, i) => { if ((s.fqa || [])[i] >= 0) onFamQ(s.lote, q); });   // las preguntas nuevas se guardan en el lote para otras partidas
      s.t = s.t.filter(t => t.j); if (s.t.length < 1) return getState(c, me, -1);   // vale con un solo equipo (modo prueba)
      s.n = s.t.length; s.ph = "roll"; s.m = "¡Empieza el juego!"; s.lv = -1; s.rd = 0;
    } else if (mine && a == "roll" && s.ph == "roll") {
      if (s.lv === s.cur) s.lv = -1;                                      // ya ha jugado su turno después del veto
      s.d = 1 + Math.floor(Math.random() * 6);
      s.m = p.n + " saca un " + s.d; s.sp = null; s.mv = null; s.mvt = s.cur; s.md = 0; s.rt = Date.now();   // md: la pantalla central avisa cuando la ficha ha llegado
      if (oca) {
        p.p = Math.min(p.p + s.d, s.goal);
        s.mv = [p.p];                                                    // recorrido de la ficha: primero la casilla donde cae…
        if (p.p >= s.goal) pickOca(s, true);
        else { const sp = ocaSpecial(p.p, s.goal); if (sp) ocaApply(s, p, sp); else pickOca(s, false); }
        s.mv.push(p.p);                                                  // …y después donde acaba (oca, calavera)
      } else if ((p.p = (p.p + s.d) % SIZE, duelTry(s, p))) {
        /* duelo: ya preparado en duelTry */
      } else {
        const cat = cellCat(p.p), g = p.p % 4 == 2 && !p.w[WEDGE.indexOf(cat)];   // casilla de gajo pendiente → nivel 3
        const df = p.p % 4 == 2 && !g && p.w[WEDGE.indexOf(cat)] == 1;            // casilla de un gajo que ya tienes → hay que defenderlo
        const r = Math.random(), l = g ? 3 : df ? DEF_LEVEL : (r < .2 ? 1 : r < .7 ? 2 : 3);       // casillas normales: 20 % / 50 % / 30 %
        pick(s, cat, l, g, df);
        if (df) s.card.d = 1;
      }
    } else if (!oca && mine && a == "buy" && s.ph == "roll" && p.pt[x] >= 100 && !p.w[x]) {
      p.pt[x] -= 100; s.m = p.n + " compra una pregunta de gajo"; s.d = 0;
      pick(s, WEDGE[x], 3, true); s.card.b = 1;
    } else if (me >= 0 && me < s.t.length && a == "addfq" && s.ph == "lobby" && typeof x == "string") {   // cada equipo (o la pantalla central) añade las suyas
      const f = x.split("|").map(z => z.replace(/[\r\n]+/g, " ").trim());
      s.fqa = s.fqa || s.fq.map(() => -1);
      if (f.length == 5 && f.every(z => z) && s.fq.length < FQ_MAX && s.fqa.filter(z => z == me).length < FQ_TEAM) { s.fq = s.fq.concat([f[0].slice(0, 140) + "|" + f.slice(1).map(z => z.slice(0, 80)).join("|")]); s.fqa = s.fqa.concat([me]); }
      else return getState(c, me, -1);
    } else if (me >= 0 && me < s.t.length && a == "delfq" && s.ph == "lobby") {                            // cada equipo solo borra las suyas (la central no ve ninguna: es sorpresa)
      s.fqa = s.fqa || s.fq.map(() => -1);
      if (s.fqa[+x] !== me) return getState(c, me, -1);
      s.fq = s.fq.filter((_, i) => i != +x); s.fqa = s.fqa.filter((_, i) => i != +x);
    } else if (a == "leave" && me >= 0 && me < s.t.length && !s.t[me].out && s.ph != "lobby" && s.ph != "end") {
      leaveTeam(s, me);
    } else if (me == -1 && a == "rejoin" && s.t[+x] && s.t[+x].out && s.ph != "end") {
      s.t[+x].out = 0; if (s.ph == "rank") s.rk = order(s, -1);
    } else if (me == -1 && a == "addmb" && typeof x == "string") {          // x = "equipo|nombre": añadir un participante durante la partida
      const k = x.indexOf("|"), i = +x.slice(0, k), n = x.slice(k + 1).trim().slice(0, 20);
      if (s.t[i] && s.t[i].j && n && s.t[i].mb.length < 10 && s.t[i].mb.indexOf(n) < 0) s.t[i].mb.push(n);
    } else if (me == -1 && a == "rmmb" && typeof x == "string") {          // x = "equipo|posición": quitar un participante (siempre queda al menos uno)
      const k = x.indexOf("|"), i = +x.slice(0, k), j = +x.slice(k + 1);
      if (s.t[i] && s.t[i].mb.length > 1 && j >= 0 && j < s.t[i].mb.length) s.t[i].mb.splice(j, 1);
    } else if (me == -1 && a == "setac" && s.ph == "lobby") {
      s.ac = x ? 1 : 0;
    } else if (me == -1 && a == "setdu" && s.ph == "lobby") {
      s.du = x ? 1 : 0;
    } else if (me == -1 && a == "setth" && s.ph == "lobby") {
      s.th = x ? 1 : 0;                                                  // estilo: 1 navideño, 0 clásico
    } else if (s.ph == "duel" && s.dq && !s.dq.done && s.dq.w >= 0 && !s.dq.t0 && Date.now() >= s.dq.sp1 - 300 && a == "drdy" && (me == s.dq.ch || me == s.dq.rv)) {
      s.dq.rdy[me] = 1;
      if (s.dq.rdy[s.dq.ch] && s.dq.rdy[s.dq.rv]) { s.dq.t0 = Date.now() + DUEL_PRE * 1000; s.dq.dl = s.dq.t0 + DUEL_T * 1000; }
    } else if (s.ph == "duel" && s.dq && !s.dq.done && s.dq.w >= 0 && !s.dq.t0 && Date.now() >= s.dq.sp1 - 300 && me == -1 && a == "dgo") {
      s.dq.t0 = Date.now() + DUEL_PRE * 1000; s.dq.dl = s.dq.t0 + DUEL_T * 1000;
    } else if (s.ph == "duel" && s.dq && !s.dq.done && s.dq.t0 && a == "dans" && me == s.dq.ord[s.dq.sq] && !s.dq.a[me] && Date.now() >= s.dq.t0 && Date.now() <= s.dq.dl + 800 && x >= 0 && x < 4) {
      s.dq.a[me] = { r: +x, ms: Date.now() - s.dq.t0 };
      resolveSub(s);
    } else if (s.ph == "duel" && s.dq && !s.dq.done && s.dq.t0 && a == "dtimeout" && Date.now() >= s.dq.dl + 800) {
      resolveSub(s);
    } else if (s.ph == "duel" && s.dq && s.dq.done && a == "go") {
      const d = s.dq; s.dq = null; s.m = "";
      if (d.fin >= 0) finish(s, d.fin);
      else { s.cur = nextCur(s, s.cur); s.rd = (s.rd || 0) + 1; s.ph = "rank"; s.rk = order(s, -1); }
    } else if (me >= 0 && me < s.t.length && a == "allrdy" && s.ph == "all" && s.al && !s.al.done && !s.al.t0) {   // cada equipo pulsa «Listos»; cuando están todos empieza la cuenta atrás
      s.al.rdy[me] = 1;
      if (s.t.every((t, i) => t.out || s.al.rdy[i])) beginAll(s);
    } else if (me == -1 && a == "allgo" && s.ph == "all" && s.al && !s.al.done && !s.al.t0) {   // la pantalla central puede empezar sin esperar a un equipo que no responde
      beginAll(s);
    } else if (me >= 0 && me < s.t.length && a == "allans" && s.ph == "all" && s.al && !s.al.done && !s.al.a[me] && s.al.t0 && Date.now() >= s.al.t0 && Date.now() <= s.al.dl + 800 && x >= 0 && x < 4) {
      s.al.a[me] = { r: +x, ms: Date.now() - s.al.t0 };
      if (s.t.every((t, i) => t.out || s.al.a[i])) resolveAll(s);
    } else if (a == "alltimeout" && s.ph == "all" && s.al && !s.al.done && s.al.t0 && Date.now() >= s.al.dl + 800) {
      resolveAll(s);
    } else if (a == "go" && s.ph == "all" && s.al && s.al.done) {
      s.al = null; s.ph = "roll"; s.m = "";
    } else if (me == -1 && a == "mvdone" && (s.ph == "ann" || s.ph == "spc" || s.ph == "duel") && s.md === 0) {
      s.md = 1;                                                          // la ficha ya ha llegado a su casilla
    } else if ((mine || me == -1) && a == "ready" && s.ph == "ann" && (s.md !== 0 || Date.now() > (s.rt || 0) + 14000)) {
      s.ph = "card";
      if (isQ(k.c)) { k.dl = Date.now() + (k.c == "mas" ? TQ_MAS : TQ[k.l]) * 1000; k.t0 = Date.now(); }   // tiempo límite en las de opciones
    } else if (mine && a == "reveal" && s.ph == "card" && !isQ(k.c) && !k.rv) {
      k.rv = 1; k.dl = Date.now() + TIME[k.c] * 1000;
    } else if (mine && a == "fifty" && s.ph == "card" && (isT(k.c) || k.c == "fam") && !k.x && (p.cm || 0) > 0) {
      p.cm--;                                                            // comodín 50/50: quita dos opciones incorrectas
      const wr = []; k.o.forEach((j, pos) => { if (j != 0) wr.push(pos); });
      k.x = wr.sort(() => Math.random() - .5).slice(0, 2);
    } else if (me == -1 && a == "skip" && (s.ph == "ann" || s.ph == "card") && k) {
      if (k.x) p.cm = (p.cm || 0) + 1;                                   // si ya habían gastado el comodín, se les devuelve
      pick(s, k.c == "fam" ? "geo" : k.c, k.l, !!k.w);                       // la pantalla central cambia la pregunta (por repetida, mala…)
    } else if (me == -1 && a == "rematch" && s.ph == "end") {
      s.t.forEach(t => { t.p = 0; t.w = [0, 0, 0, 0, 0, 0]; t.pt = [0, 0, 0, 0, 0, 0]; t.cm = 1; t.sk = 0; t.vt = 0; });
      s.lv = -1; s.rd = 0; s.al = null; s.dq = null;
      s.st = newStats(s.n); s.sm = { f: null, m: null }; s.u = s.u.filter(x => x.indexOf("fam-") != 0);
      s.cur = nextCur(s, s.cur); s.ph = "roll"; s.m = "¡Revancha! Mismas preguntas sin repetir."; s.card = null; s.r = null; s.d = 0; s.win = null; s.rk = null; s.sp = null; s.mv = null;
      if (s.u.length > 150) s.u = s.u.slice(-150);
    } else if (a == "timeout" && s.ph == "card" && isQ(k.c) && Date.now() >= k.dl - 400) {
      s.r = { ok: false }; p.sk = 0;
      rec(s, s.cur, k, false, 0);
      const b = oca ? ocaFail(s, p, k) : 0, lost = loseWedge(p, k);
      s.m = "⏰ ¡Tiempo! " + p.n + " no responde a tiempo" + (b ? " y retrocede " + b + (b == 1 ? " casilla" : " casillas") : "") + (lost ? " y pierde el gajo " + lost : "") + ". Pasa el turno.";
      s.ph = "res";
    } else if (mine && s.ph == "card" && (isQ(k.c) ? (a == "ans" && !(k.x && k.x.indexOf(x) >= 0)) : a == "judge" && k.rv)) {
      const late = isQ(k.c) && Date.now() > k.dl + 2500;               // respuesta fuera de tiempo
      const ok = !late && (isQ(k.c) ? k.o[x] == 0 : !!x), wi = WEDGE.indexOf(k.c);
      let gain = "¡Bien hecho!";
      if (ok && !oca) {
        if (k.w) { p.w[wi] = 1; gain = "¡Gajo conseguido!"; }
        else if (wi >= 0 && !p.w[wi]) { p.pt[wi] += PTS[k.l]; gain = "+" + PTS[k.l] + " puntos"; }
        else if (wi >= 0) gain = "¡Bien! (ya tenéis ese gajo: no suma puntos)";
      }
      let vg = 0;
      if (ok && k.c == "fam") { if ((p.vt || 0) < 1) { p.vt = 1; vg = 1; gain = "¡Bien hecho! ¡Ganan un veto 🚫!"; } else { vg = -1; gain = "¡Bien hecho! (ya guardan un veto)"; } }
      let rc = 0;
      if (ok) {                                                          // racha: cada 4 aciertos seguidos → un comodín 50/50 más
        p.sk = (p.sk || 0) + 1;
        if (p.sk % RACHA == 0) { if ((p.cm || 0) < CM_MAX) { p.cm = (p.cm || 0) + 1; rc = p.sk; } else rc = -p.sk; }   // rc negativo: racha cumplida pero ya tienen el máximo
      } else p.sk = 0;
      rec(s, s.cur, k, ok, (ok && k.t0) ? Date.now() - k.t0 : 0);
      const b = (!ok && oca) ? ocaFail(s, p, k) : 0;
      const lost = (!ok && !oca) ? loseWedge(p, k) : "";
      const bk = (b ? " y retrocede " + b + (b == 1 ? " casilla" : " casillas") : "") + (lost ? " y pierde el gajo " + lost : "");
      s.r = { ok: ok, rc: rc, vg: vg };
      s.m = ok ? "✅ " + p.n + ": " + gain + (oca && k.w ? " ¡Llega a la meta!" : " Vuelve a tirar.")
        : (late ? "⏰ ¡Tiempo! " + p.n + " no llega a tiempo" + bk + ". Pasa el turno." : "❌ " + p.n + " falla" + bk + ". Pasa el turno.");
      s.ph = "res";
      if (ok && k.w && (oca || p.w.reduce((q, z) => q + z, 0) >= (s.goal || 6))) finish(s, s.cur);
    } else if (a == "next" && (s.ph == "res" || s.ph == "spc")) {
      const ok = s.r.ok; s.card = null; s.r = null; s.d = 0; s.m = ""; s.sp = null; s.mv = null;
      if (ok) s.ph = "roll";                                             // acierta: vuelve a tirar
      else {
        s.cur = nextCur(s, s.cur); s.rd = (s.rd || 0) + 1;               // falla: cambio de turno
        if (na(s) > 1) { s.ph = "rank"; s.rk = order(s, -1); } else s.ph = "roll";   // con varios equipos, sale la clasificación
      }
    } else if (a == "veto" && canVeto(s, me)) {                            // un equipo veta al que va ganando: pierde el turno
      const by = s.t[me]; by.vt--; s.lv = s.cur; s.vet = { by: me, to: s.cur };
      if (s.st && s.st[me]) s.st[me].vu = (s.st[me].vu || 0) + 1;                   // premio «Los vetadores»
      s.m = "🚫 " + by.n + " veta a " + p.n + ": ¡pierde el turno!";
      s.card = null; s.r = null; s.d = 0; s.sp = null; s.mv = null;
      s.cur = nextCur(s, s.cur); s.ph = "vet"; s.rd = (s.rd || 0) + 1;
    } else if (a == "go" && (s.ph == "rank" || s.ph == "vet") && (me < 0 || !vwin(s) || Date.now() - (s.ts || 0) >= VETO_WIN - 300)) {
      if (na(s) > 1 && (s.rd || 0) >= allEvery(s)) startAll(s); else s.ph = "roll";
    } else return getState(c, me, -1);
    if (na(s) && s.t[s.cur] && s.t[s.cur].out && (s.ph == "roll" || s.ph == "rank" || s.ph == "vet")) s.cur = nextCur(s, s.cur);   // nunca le toca a un equipo que ha abandonado
    save(c, s);
    return getState(c, me, -1);
  } finally { L.releaseLock(); }
}

// La pantalla central carga un lote de preguntas de la familia (items = "pregunta|correcta|inc1|inc2|inc3") y/o le pone nombre a la partida
function loadFq(c, name, items) {
  const L = LockService.getScriptLock(); L.waitLock(5000);
  try {
    const s = load(c); if (!s || s.ph != "lobby") return null;
    s.fqa = s.fqa || s.fq.map(() => -1);
    const keep = s.fq.map((_, i) => i).filter(i => s.fqa[i] >= 0);                 // se mantienen las que han escrito los equipos esta vez
    s.fq = keep.map(i => s.fq[i]); s.fqa = keep.map(i => s.fqa[i]);
    const seen = {}; s.fq.forEach(q => { seen[q.split("|")[0].toLowerCase()] = 1; });
    (items || []).forEach(q => {
      const f = String(q).split("|").map(z => z.trim());
      if (f.length != 5 || !f.every(z => z) || seen[f[0].toLowerCase()] || s.fq.length >= FQ_MAX) return;
      seen[f[0].toLowerCase()] = 1; s.fq.push(f[0].slice(0, 140) + "|" + f.slice(1).map(z => z.slice(0, 80)).join("|")); s.fqa.push(-2);
    });
    s.lote = String(name || "").trim().slice(0, 40);
    save(c, s); return getState(c, -1, -1);
  } finally { L.releaseLock(); }
}

// Modo Oca: quien falla retrocede casillas (más cuanto más difícil era la pregunta)
// Si se falla la pregunta de defensa de un gajo ya conseguido, se pierde ese gajo (y sus puntos de esa categoría vuelven a cero)
function loseWedge(p, k) {
  if (!k.d) return "";
  const wi = WEDGE.indexOf(k.c);
  if (wi < 0 || !p.w[wi]) return "";
  p.w[wi] = 0; p.pt[wi] = 0;
  return CATN[k.c] || "";
}
function ocaFail(s, p, k) {
  const b = k.w ? OCA_FINAL_BACK : OCA_BACK[k.l];
  p.p = Math.max(0, p.p - b); return b;
}
