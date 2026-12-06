import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { openRegister } from './register.ts';

const store = openRegister(process.env.DEMO_DB || 'demo.sqlite');
const files = new Map([
  ['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']],
  ['/style.css',['style.css','text/css']],
]);
const host = '127.0.0.1:4173';
createServer(async (req,res) => {
  res.setHeader('Content-Type','application/json');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'");
  if (req.headers.host !== host) { res.writeHead(403).end(); return; }
  const file = files.get(req.url || '');
  if (req.method === 'GET' && file) {
    res.setHeader('Content-Type',file[1]+'; charset=utf-8');
    res.end(readFileSync(new URL(file[0],import.meta.url)));
  } else if (req.method === 'GET' && req.url === '/state') {
    res.end(JSON.stringify(store.snapshot()));
  } else if (req.method === 'POST' && req.url === '/sales') {
    if (req.headers.origin !== 'http://'+host || req.headers['content-type'] !== 'application/json') {
      res.writeHead(403).end(); return;
    }
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 8192) throw Error('Request too large');
      }
      const { token, currency, lines } = JSON.parse(body);
      const id = store.sell(token,currency,lines);
      res.end(JSON.stringify({ id }));
    } catch (error) {
      const message = error instanceof Error && /^(Invalid (line|sale)|Insufficient stock|Receipt key|Unknown product)/.test(error.message)
        ? error.message : 'Could not process sale';
      res.writeHead(400).end(JSON.stringify({ error: message }));
    }
  } else res.writeHead(404).end();
}).listen(4173,'127.0.0.1',() => console.log('Register ready at http://'+host));
