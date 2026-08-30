const CACHE_NAME = 'porto-seguro-v26';
const ARQUIVOS = [
    './',
    './index.html',
    './style.css',
    './storage.js',
    './emotions.js',
    './audio.js',
    './script.js',
    './sync.js',
    './manifest.webmanifest',
    './favicon.svg',
    './privacidade.html'
];

self.addEventListener('install', (evento) => {
    evento.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ARQUIVOS))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (evento) => {
    evento.waitUntil(
        caches.keys().then((nomes) => Promise.all(
            nomes
                .filter((nome) => nome.startsWith('porto-seguro-') && nome !== CACHE_NAME)
                .map((nome) => caches.delete(nome))
        ))
    );
    self.clients.claim();
});

self.addEventListener('fetch', (evento) => {
    if (evento.request.method !== 'GET' || new URL(evento.request.url).origin !== self.location.origin) return;

    evento.respondWith(
        fetch(evento.request)
            .then((resposta) => {
                if (resposta.ok) {
                    const copia = resposta.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(evento.request, copia));
                }
                return resposta;
            })
            .catch(() => caches.match(evento.request).then((resposta) => resposta || caches.match('./index.html')))
    );
});
