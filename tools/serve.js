/* Optional local web server for the game, with no dependencies.
 *   node tools/serve.js         this computer only
 *   node tools/serve.js --lan   also reachable by others on your network
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const PUBLIC = ['index.html', 'js', 'css'];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
  const top = path.relative(root, file).split(path.sep)[0];
  if (!PUBLIC.includes(top) || !types[path.extname(file)]) {
    res.writeHead(404);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { 'Content-Type': types[path.extname(file)], 'Cache-Control': 'no-store' });
    res.end(err ? '' : data);
  });
});

const lan = process.argv.includes('--lan');
const port = Number(process.env.PORT) || 5173;
server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`Tetris War is running at http://localhost:${port}`);
  if (!lan) return console.log('Add --lan to let another computer on your network join.');
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) console.log(`Friend opens:  http://${net.address}:${port}`);
    }
  }
});
