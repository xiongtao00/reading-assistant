import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { relative } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
export default defineConfig({
  resolve: { alias: { '@libs': `${root}libs` }, dedupe: ['react', 'react-dom'] },
  esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'reading-pdf-worker',
    configureServer(server) {
      server.middlewares.use('/pdf/pdf.worker.min.mjs', (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript');
        response.end(readFileSync(`${root}node_modules/pdfjs-dist/build/pdf.worker.min.mjs`));
      });
    },
    closeBundle() {
      mkdirSync(new URL('./dist/pdf', import.meta.url), { recursive: true });
      copyFileSync(`${root}node_modules/pdfjs-dist/build/pdf.worker.min.mjs`, new URL('./dist/pdf/pdf.worker.min.mjs', import.meta.url));
      const dist = new URL('./dist/', import.meta.url);
      const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && entry.name !== 'offline.js').map(entry => `${entry.parentPath}/${entry.name}`);
      const version = createHash('sha256');
      for (const file of files.sort()) version.update(readFileSync(file));
      const paths = files.map(file => `/${relative(fileURLToPath(dist), file)}`);
      // Only public bundled app resources enter this cache; never API or user data.
      writeFileSync(new URL('offline.js', dist), `const cacheName = 'reading-app-${version.digest('hex').slice(0, 16)}';
const resources = ${JSON.stringify(paths)};
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(resources)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('reading-app-') && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const path = event.request.mode === 'navigate' ? '/index.html' : url.pathname;
  if (!resources.includes(path)) return;
  event.respondWith(caches.open(cacheName).then(cache => cache.match(path)).then(response => response || fetch(event.request)));
});
`);
    },
  }],
  build: { target: 'es2022' },
});
