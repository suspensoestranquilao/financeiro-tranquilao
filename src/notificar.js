import { supabase } from './supabase.js';

// Avisa no celular quando a ordem fica totalmente paga.
// Se o aviso falhar, o pagamento continua lançado normalmente.
export async function avisarSeOSPaga(osId) {
  try {
    await supabase.functions.invoke('notificar-pagamento', { body: { os_id: osId } });
  } catch {
    // ignora: o lançamento já foi feito
  }
}
