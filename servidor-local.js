/**
 * SERVIDOR LOCAL: juega SIN internet, solo con una red wifi (aunque no tenga salida a internet).
 * Usa los mismos archivos del juego: Code.gs, Banco*.gs e Index.html (tienen que estar en esta misma carpeta).
 *
 * Uso:  node servidor-local.js
 * Luego abre en la pantalla central y en los móviles la dirección que aparece (http://192.168.x.x:8080).
 */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const PORT = process.env.PORT || 8080;

// Sustitutos locales de los servicios de Google que usa Code.gs
const store = {};
global.PropertiesService = { getScriptProperties: () => ({ getProperty: k => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = v; } }) };
global.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
global.HtmlService = {};

const banks = fs.readdirSync(__dirname).filter(f => /^Banco.*\.gs$/.test(f)).sort();
const src = banks.concat(['Code.gs']).map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n')
  + '\n;globalThis.API = { createRoom, joinRoom, getState, act, roomInfo };';
(0, eval)(src);
const API = globalThis.API;
API.appUrl = () => '';

// Hace que Index.html funcione igual que en Apps Script: google.script.run -> peticiones a este servidor
const SHIM = `<script>window.google={script:{get run(){let ok,ko;const r=new Proxy({},{get:(_,f)=>{
 if(f=="withSuccessHandler")return h=>{ok=h;return r};if(f=="withFailureHandler")return h=>{ko=h;return r};
 return(...a)=>{fetch("/rpc",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({f,a})})
 .then(x=>x.json()).then(j=>ok&&ok(j.r)).catch(e=>ko&&ko(e))}}});return r}}};</script>`;

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/rpc') {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      try {
        const { f, a } = JSON.parse(body);
        if (!API[f]) throw new Error('función desconocida');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ r: API[f](...a) }));
      } catch (e) { res.writeHead(500); res.end(JSON.stringify({ error: String(e) })); }
    });
  } else {
    const html = fs.readFileSync(path.join(__dirname, 'Index.html'), 'utf8').replace('<head>', '<head>' + SHIM);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log('\n🎲 Gran Tablero Familiar (modo local, sin internet)\n');
  console.log('Abre esta dirección en la pantalla central y en los móviles (misma wifi):\n');
  Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal)
    .forEach(i => console.log('   http://' + i.address + ':' + PORT));
  console.log('\nPara parar el servidor: Ctrl + C\n');
});
