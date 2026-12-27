// Ativa logo e assume a página, para o app instalado usar a versão nova
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Sem um manipulador de rede, o Chrome não abre o app instalado em tela cheia
self.addEventListener('fetch', () => {});

// Recebe o aviso de pagamento e mostra a notificação, mesmo com o app fechado
self.addEventListener('push', (e) => {
  let dados = { title: 'Pagamento recebido', body: 'Uma ordem de serviço foi paga' };
  try { dados = e.data.json(); } catch (_) {}
  e.waitUntil(
    self.registration.showNotification(dados.title, {
      body: dados.body,
      icon: '/icon-192.png',
      tag: 'pagamento-' + (dados.os || ''),
      renotify: true,
      data: { os: dados.os || null },
    })
  );
});

// Ao tocar no aviso, abre o app já na ordem de serviço correspondente
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const os = e.notification.data?.os || null;
  e.waitUntil((async () => {
    const abas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (abas.length) {
      const aba = abas[0];
      await aba.focus();
      if (os) aba.postMessage({ tipo: 'abrir-os', os });
      return;
    }
    return self.clients.openWindow(os ? `/?os=${os}` : '/');
  })());
});
