import { supabase, fmt } from './supabase.js';

// Canal do ntfy no celular. Quem souber esse nome vê os avisos.
const CANAL_NTFY = 'tranquilao-6f2202fff784dc3ea9060813';

// Avisa no celular quando a ordem fica totalmente paga.
// Se o aviso falhar, o pagamento continua lançado normalmente.
export async function avisarSeOSPaga(osId) {
  try {
    const { data: os, error } = await supabase
      .from('ordens_servico')
      .select('numero, valor_total, status, clientes(nome), recebimentos(valor)')
      .eq('id', osId)
      .single();
    if (error || !os || os.status === 'cancelado') return;

    const pago = (os.recebimentos || []).reduce((s, r) => s + Number(r.valor), 0);
    if (pago < Number(os.valor_total)) return;

    // Título e etiquetas vão na URL (e não em cabeçalhos), para o navegador não exigir checagem prévia
    const titulo = encodeURIComponent('Ordem de servico paga');
    const etiquetas = encodeURIComponent('white_check_mark,moneybag');
    const resposta = await fetch(`https://ntfy.sh/${CANAL_NTFY}?title=${titulo}&tags=${etiquetas}`, {
      method: 'POST',
      body: `OS #${os.numero} · ${os.clientes?.nome ?? 'cliente'} · ${fmt(os.valor_total)}`,
    });
    if (!resposta.ok) console.error('Aviso não enviado: HTTP', resposta.status);
  } catch (e) {
    // o lançamento já foi feito; o erro fica visível no console do navegador
    console.error('Aviso não enviado:', e);
  }
}
