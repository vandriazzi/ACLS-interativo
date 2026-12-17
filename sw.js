/* ACLS interativo: service worker.
   Dois papéis: tornar o app instalável (o Chrome exige um SW com fetch)
   e deixar o app abrir sem internet. O progresso do estudante fica no
   localStorage do navegador; o SW não lê nem grava nada disso. */

/* Mudar VERSAO só quando o jeito de guardar mudar: o activate apaga
   os caches de nome diferente. Publicar versão nova da página não exige mexer aqui. */
const VERSAO = "acls-v1";
const CASCA = ["./", "./manifest.json", "./icones/icon-192.png", "./icones/icon-512.png"];
const REDE_PACIENCIA = 4000; // ms

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(CASCA)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* A página vem da rede primeiro: com internet, abre sempre a versão publicada.
   O cache só responde sem rede, ou se a rede demorar mais que REDE_PACIENCIA.
   Figuras e ícones saem do cache primeiro, e a rede regrava em segundo plano. */
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(req.mode === "navigate" ? redePrimeiro(req) : cachePrimeiro(req));
});

function guardavel(resp) {
  return !!resp && resp.status === 200 && resp.type === "basic" && !resp.redirected;
}

async function redePrimeiro(req) {
  const cache = await caches.open(VERSAO);
  const daRede = fetch(req).then((resp) => guardavel(resp) ? cache.put(req, resp.clone()).then(() => resp) : resp);
  daRede.catch(() => {});
  const cacheado = () => cache.match(req, { ignoreSearch: true }).then((c) => c || cache.match("./"));
  const paciencia = new Promise((ok) => setTimeout(ok, REDE_PACIENCIA, "devagar"));
  try {
    const vencedor = await Promise.race([daRede, paciencia]);
    if (vencedor !== "devagar") return vencedor;
    return (await cacheado()) || (await daRede);
  } catch (_) {
    return cacheado();
  }
}

function cachePrimeiro(req) {
  return caches.open(VERSAO).then((cache) => cache.match(req, { ignoreSearch: true }).then((cacheado) => {
    const daRede = fetch(req).then((resp) => { if (guardavel(resp)) cache.put(req, resp.clone()); return resp; })
      .catch(() => cacheado);
    return cacheado || daRede;
  }));
}

/* O app instalado que volta do segundo plano não recarrega a página. Ao voltar
   a ficar visível, a página pede esta conferência: a página publicada é comparada
   com a guardada e, se mudou, a aba recebe "acls:nova-versao" e mostra a barra
   Recarregar. Nunca recarrega sozinho: pode haver um caso ou um registro em andamento. */
async function conferirVersao(url, cliente) {
  try {
    const cache = await caches.open(VERSAO);
    const antigo = await cache.match(url, { ignoreSearch: true });
    const novo = await fetch(url, { cache: "no-cache" });
    if (!guardavel(novo)) return;
    await cache.put(url, novo.clone());
    if (!antigo || !cliente) return;
    const [a, b] = await Promise.all([antigo.text(), novo.text()]);
    if (a !== b) cliente.postMessage({ tipo: "acls:nova-versao" });
  } catch (_) { /* sem rede, fica para a próxima */ }
}

self.addEventListener("message", (e) => {
  if (e.data && e.data.tipo === "acls:conferir" && e.data.url) e.waitUntil(conferirVersao(e.data.url, e.source));
});
