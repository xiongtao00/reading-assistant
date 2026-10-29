const http = require('node:http');
const fs = require('node:fs');
const ts = require('typescript');
function fixture(file) { const module = { exports: {} }; new Function('module','exports','require','Buffer',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(module,module.exports,require,Buffer); return module.exports; }
const {readingWebHtml} = fixture('tests/e2e/fixtures/reading-web.ts');
const {docxPicture} = fixture('tests/e2e/fixtures/reading-docx.ts');
const states = new Map();
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/state' && request.method === 'POST') { let body=''; for await (const chunk of request) body+=chunk; const input=JSON.parse(body); states.set(input.key, {version:1,count:0,images:0,...states.get(input.key),...input}); response.end('OK'); return; }
  const key=url.searchParams.get('case')||'default';
  if (url.pathname === '/stats') { response.setHeader('Content-Type','application/json'); response.end(JSON.stringify(states.get(key)||{})); return; }
  const state=states.get(key)||{version:1,count:0,images:0}; states.set(key,state); state.count++;
  state.cookie=request.headers.cookie;state.authorization=request.headers.authorization;state.referer=request.headers.referer;
  const path=url.pathname.split('/').slice(2).join('/');
  if (path === 'article' && state.hold) {
    state.started = (state.started || 0) + 1;
    const timer = setTimeout(() => { response.writeHead(200, {'content-type':'text/html'}); response.end(readingWebHtml(state.version, `/diagram.png?case=${key}`)); }, 30000);
    response.on('close', () => { clearTimeout(timer); if (!response.writableEnded) state.aborted = (state.aborted || 0) + 1; });
    return;
  }
  if (state.offline) { response.writeHead(503); response.end(); return; }
  if (path==='loop') { response.writeHead(302,{location:`/loop?case=${key}`});response.end();return; }
  if (path==='redirect-private') { response.writeHead(302,{location:'http://127.0.0.1/secret'});response.end();return; }
  if (path==='redirect') { response.writeHead(302,{location:`https://article.reading.test/article?case=${key}`});response.end();return; }
  if (path==='large') { response.writeHead(200,{'content-type':'text/html','content-length':6*1024*1024});response.end();return; }
  if (path==='pdf') { response.writeHead(200,{'content-type':'application/pdf'});response.end('%PDF-1.0');return; }
  if (path==='empty') { response.writeHead(200,{'content-type':'text/html'});response.end('<html><body><nav>Home</nav><div>Loading...</div></body></html>');return; }
  if (path==='gzip' || path==='compressed-large') { const body=path==='gzip'?readingWebHtml(state.version,`/diagram.png?case=${key}`):'x'.repeat(6*1024*1024);const bytes=require('node:zlib').gzipSync(body);response.writeHead(200,{'content-type':'text/html','content-encoding':'gzip','content-length':bytes.length});response.end(bytes);return; }
  if (path==='diagram.png') { state.images++; if(state.failImages){response.writeHead(404);response.end();return;} response.writeHead(200,{'content-type':'image/png'});response.end(docxPicture);return; }
  response.writeHead(200,{'content-type':'text/html; charset=utf-8'});response.end(readingWebHtml(state.version, `/diagram.png?case=${key}`));
});
server.listen(7004,'127.0.0.1',()=>console.log('Reading web fixtures: 7004'));
