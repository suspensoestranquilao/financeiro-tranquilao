// Recebe o aviso de pagamento e mostra a notificação, mesmo com o app fechado
self.addEventListener('push', (e) => {
  let dados = { title: 'Pagamento recebido', body: 'Uma ordem de serviço foi paga' };
  try { dados = e.data.json(); } catch (_) {}
  e.waitUntil(
    self.registration.showNotification(dados.title, {
      body: dados.body,
      icon: '/icon-192.png',
      tag: 'pagamento',
      renotify: true,
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((abas) =>
      abas.length ? abas[0].focus() : self.clients.openWindow('/')
    )
  );
});
