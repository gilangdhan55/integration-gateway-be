import express from 'express';
import { lstatSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import helmet from 'helmet';

const frontend = express.Router();
const root = fileURLToPath(new URL('../../front-end/', import.meta.url));
const index = join(root, 'index.html');

// Allow the build's inline theme initializer without enabling arbitrary inline scripts.
const isFile = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isFile();
const html = isFile(index) ? readFileSync(index, 'utf8') : '';
const hashes = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/gi), ([, script]) =>
  "'sha256-" + createHash('sha256').update(script.replace(/\r\n?/g, '\n')).digest('base64') + "'"
);

frontend.use(helmet.contentSecurityPolicy({
  directives: {
    scriptSrc: ["'self'", ...hashes],
    imgSrc: ["'self'", "data:", "https://app3.pkserve.com/pk-action-plan/upload/fotoprofil/"],
    upgradeInsecureRequests: null
  }
}));
// Only expose build assets. Never resolve a React route as a filesystem path.
const asset = /^\/assets\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:js|css|svg|webp|png|jpe?g|gif|avif|ico|woff2?|ttf)$/;
const privateFolder = /^\/(?:env|src|dist|node_modules|migrations|config|logs?|backups?|front-end)(?:\/|$)/i;
frontend.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const path = req.path;
  if (asset.test(path) || path === '/favicon.svg' || path === '/icons.svg') {
    if (path.startsWith('/assets/') && !lstatSync(join(root, 'assets'), { throwIfNoEntry: false })?.isDirectory()) {
      return next();
    }
    const file = join(root, path);
    if (!isFile(file)) return next();
    return res.sendFile(file);
  }

  if (path !== '/' && path !== '/index.html') {
    let route: string;
    try {
      route = decodeURIComponent(path);
    } catch {
      return next();
    }
    if (/[.\\%:\x00-\x1f]/.test(route) || route.includes('//') || privateFolder.test(route) ||
        /^\/assets(?:\/|$)/i.test(route) || !req.accepts('html')) return next();
  }
  if (!isFile(index)) return next();
  res.sendFile(index);
});

export default frontend;
