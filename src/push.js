import { supabase } from './supabase.js';

// Chave pública do aviso (a privada fica só no servidor)
const CHAVE_PUBLICA = 'BD9PCi2lfqSzip_pG3BaZfarNAccaV6Wq8DT3GguSPMC0lawgLQCZnGSL6Hy63w4KSRHHwRhY0vefC8MP7t-k3g';

function chaveBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const base = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from([...atob(base)].map((c) => c.charCodeAt(0)));
}

export const avisosSuportados = () => 'serviceWorker' in navigator && 'PushManager' in window;

// Ativa os avisos neste aparelho para o usuário logado
export async function ativarAvisos(perfilId) {
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') throw new Error('Permissão negada.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(CHAVE_PUBLICA) });
  }
  const j = sub.toJSON();
  const { error } = await supabase.from('push_inscricoes').upsert(
    { perfil_id: perfilId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth },
    { onConflict: 'endpoint' }
  );
  if (error) throw error;
}
