// [Ember] Serves the Demo Shop fixture for the e2e suite (playwright.config.ts).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('fixtures/shop');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const port = Number(process.env.PORT ?? 4173);

http
  .createServer((req, res) => {
    const clean = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.normalize(path.join(root, clean));
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    if (file.endsWith(path.sep)) file = path.join(file, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        'content-type': types[path.extname(file)] ?? 'application/octet-stream',
      });
      res.end(data);
    });
  })
  .listen(port, () => console.log(`Demo Shop on http://localhost:${port}`));
