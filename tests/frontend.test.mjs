import test from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'node:http';
import { readdirSync, existsSync } from 'node:fs';
import express from 'express';
import frontend from '../src/routes/frontend.ts';

test('frontend file access', async t => {
  const server = express().use(frontend).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const check = (path, expected) => new Promise((resolve, reject) => {
    get({ hostname: '127.0.0.1', port: server.address().port, path }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    }).on('error', reject);
  }).then(status => assert.equal(status, expected, path));

  for (const path of [
    '/.env', '/.env.development', '/.git/config', '/env', '/src', '/config',
    '/node_modules', '/package.json', '/src/app.ts', '/assets/.env',
    '/assets/app.js.map', '/assets/backup.sql', '/assets/../.env',
    '/%2eenv', '/assets/%2e%2e%2f.env', '/%252eenv', '/assets/..%5c.env',
    '/assets/.hidden.js', '/assets/missing.js', '/%ZZ'
  ]) await check(path, 404);

  if (existsSync('front-end/index.html')) {
    for (const path of ['/', '/index.html', '/dashboard']) await check(path, 200);
    for (const file of readdirSync('front-end/assets')) {
      if (/\.(js|css|webp)$/.test(file) && !file.startsWith('.')) await check('/assets/' + file, 200);
    }
  }
});
