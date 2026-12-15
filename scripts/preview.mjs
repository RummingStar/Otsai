import {createServer} from 'node:http';
import worker from '../dist/server/index.js';
const port = Number(process.env.PORT || 4173);
const base = 'http://127.0.0.1:' + port;
createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) {res.writeHead(400).end();return;}
  try {
    const url = new URL(req.url,base);
    if (url.origin !== base) {res.writeHead(400).end();return;}
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405).end();return;}
    const request = new Request(url,{method:req.method});
    const reply = await worker.fetch(request,{});
    res.writeHead(reply.status,Object.fromEntries(reply.headers));
    res.end(Buffer.from(await reply.arrayBuffer()));
  } catch {res.writeHead(500).end('Local preview failed');}
}).listen(port,'127.0.0.1',()=>console.log(base));
