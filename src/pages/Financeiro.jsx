import { useEffect, useMemo, useState } from 'react';
import { supabase, fmt, hojeISO, dataBR, erroLegivel } from '../supabase.js';

const FORMAS = ['Pix', 'Dinheiro', 'Cartão', 'Transferência', 'Outro'];
const CATEGORIAS = ['Peças', 'Aluguel', 'Energia / água', 'Salários', 'Impostos', 'Transporte', 'Outros'];
const LIMITE_ARQUIVO = 10 * 1024 * 1024;

// ---------- helpers de data e valor ----------
function addDias(iso, n) {
  const d = new Date(iso + 'T00:00');
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
}
function intervalo(tipo, ref) {
  if (tipo === 'dia') return [ref, ref];
  if (tipo === 'mes') {
    const d = new Date(ref + 'T00:00');
    return [
      new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA'),
      new Date(d.getFullYear(), d.getMonth() + 1, 0).toLocaleDateString('en-CA'),
    ];
  }
  const d = new Date(ref + 'T00:00');
  const diff = d.getDay() === 0 ? -6 : 1 - d.getDay();
  const ini = addDias(ref, diff);
  return [ini, addDias(ini, 6)];
}
const diasDesde = (iso) => Math.floor((new Date(hojeISO() + 'T00:00') - new Date(iso + 'T00:00')) / 86400000);
const soma = (arr) => arr.reduce((s, x) => s + (Number(x.valor) || 0), 0);
const totalOrcamento = (o) => (o.orcamento_itens || []).reduce((s, i) => s + i.quantidade * i.valor_unitario, 0);
const somaPor = (arr, chave) => {
  const m = {};
  arr.forEach((x) => { const k = x[chave] || '—'; m[k] = (m[k] || 0) + (Number(x.valor) || 0); });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
};
const digitos = (t) => (t || '').replace(/\D/g, '');
function linkWhatsApp(telefone, mensagem) {
  let d = digitos(telefone);
  if (!d) return null;
  if (!(d.length > 11 && d.startsWith('55'))) d = '55' + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(mensagem)}`;
}
const csvCampo = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const csvValor = (v) => Number(v || 0).toFixed(2).replace('.', ',');

export default function Financeiro({ perfil }) {
  const [subaba, setSubaba] = useState('relatorio');
  const [recs, setRecs] = useState([]);
  const [saidas, setSaidas] = useState([]);
  const [fechamentos, setFechamentos] = useState([]);
  const [caixaDia, setCaixaDia] = useState(hojeISO());
  const [faturas, setFaturas] = useState([]);
  const [faturaOss, setFaturaOss] = useState([]);
  const [novaFatura, setNovaFatura] = useState({ cliente_id: '', data: hojeISO() });
  const [recebendo, setRecebendo] = useState(null); // { fatura, valor, forma, data }
  const [imprimirFatura, setImprimirFatura] = useState(null);
  const [filtroFatura, setFiltroFatura] = useState('abertas'); // 'abertas' | 'todas'
  const [clienteFatura, setClienteFatura] = useState('');
  const [oss, setOss] = useState([]);
  const [orcs, setOrcs] = useState([]);
  const [tipo, setTipo] = useState('semana');
  const [ref, setRef] = useState(hojeISO());
  const [diasCobranca, setDiasCobranca] = useState(3);
  const [rf, setRf] = useState({ data: hojeISO(), cliente_id: '', os_id: '', valor: '', forma: 'Pix' });
  const [sf, setSf] = useState({ data: hojeISO(), descricao: '', categoria: 'Outros', forma: 'Pix', valor: '', arquivo: null });
  const [imprimindo, setImprimindo] = useState(false);
  const [clientes, setClientes] = useState([]);
  const [links, setLinks] = useState({});
  const [armado, setArmado] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');

  async function carregar() {
    const [r, s, o, b, c] = await Promise.all([
      supabase.from('recebimentos').select('*, clientes(nome, telefone), ordens_servico(numero)').order('data', { ascending: false }),
      supabase.from('saidas').select('*').order('data', { ascending: false }),
      supabase.from('ordens_servico').select('id, cliente_id, numero, data, valor_total, desconto, status, clientes(nome, telefone), recebimentos(valor)').neq('status', 'cancelado').order('data'),
      supabase.from('orcamentos').select('id, numero, data, clientes(nome, telefone), orcamento_itens(quantidade, valor_unitario)').eq('status', 'aberto').order('data'),
      supabase.from('clientes').select('id, nome, faturado').order('nome'),
    ]);
    const primeiro = r.error || s.error || o.error || b.error || c.error;
    if (primeiro) return setErro(erroLegivel(primeiro));
    setRecs(r.data); setSaidas(s.data); setOss(o.data); setOrcs(b.data); setClientes(c.data);
    const { data: fch } = await supabase.from('caixa_fechamentos').select('*').order('data', { ascending: false });
    setFechamentos(fch || []);
    const [fat, fos] = await Promise.all([
      supabase.from('faturas').select('*, clientes(nome)').order('vencimento', { ascending: false }),
      supabase.from('ordens_servico').select('id, numero, data, concluido_em, valor_total, desconto, fatura_id, veiculos(placa, modelo), recebimentos(valor)').not('fatura_id', 'is', null),
    ]);
    setFaturas(fat.data || []);
    setFaturaOss(fos.data || []);
  }

  // Quinzena que contém a data: 1 a 15, ou 16 até o fim do mês
  function quinzenaDe(dataISO) {
    const d = new Date(dataISO + 'T00:00');
    const ano = d.getFullYear();
    const mes = d.getMonth();
    const dia = d.getDate();
    const ini = dia <= 15 ? 1 : 16;
    const fim = dia <= 15 ? 15 : new Date(ano, mes + 1, 0).getDate();
    const iso = (day) => new Date(ano, mes, day).toLocaleDateString('en-CA');
    return [iso(ini), iso(fim)];
  }

  async function gerarFatura() {
    if (!novaFatura.cliente_id) return setErro('Escolha o cliente.');
    const [ini, fim] = quinzenaDe(novaFatura.data);
    setErro(''); setMsg('');
    const { error } = await supabase.rpc('gerar_fatura', { p_cliente: novaFatura.cliente_id, p_inicio: ini, p_fim: fim });
    if (error) return setErro(erroLegivel(error));
    setMsg(`Fatura gerada (${dataBR(ini)} a ${dataBR(fim)}).`);
    carregar();
  }

  async function receberFatura() {
    const valor = Number(String(recebendo.valor).replace(',', '.'));
    if (!valor || valor <= 0) return setErro('Informe um valor maior que zero.');
    setErro(''); setMsg('');
    const { error } = await supabase.rpc('pagar_fatura', {
      p_fatura: recebendo.fatura.id, p_valor: valor, p_forma: recebendo.forma, p_data: recebendo.data,
    });
    if (error) return setErro(erroLegivel(error));
    setMsg('Recebimento registrado na fatura.');
    setRecebendo(null);
    carregar();
  }

  async function fecharCaixa() {
    if (!window.confirm(`Fechar o caixa de ${dataBR(caixaDia)}? Depois disso nada desse dia pode ser alterado.`)) return;
    setErro(''); setMsg('');
    const { error } = await supabase.rpc('fechar_caixa', { p_data: caixaDia });
    if (error) return setErro(erroLegivel(error));
    setMsg(`Caixa de ${dataBR(caixaDia)} fechado.`);
    carregar();
  }

  async function reabrirCaixa() {
    if (!window.confirm(`Reabrir o caixa de ${dataBR(caixaDia)}?`)) return;
    setErro(''); setMsg('');
    const { error } = await supabase.rpc('reabrir_caixa', { p_data: caixaDia });
    if (error) return setErro(erroLegivel(error));
    setMsg(`Caixa de ${dataBR(caixaDia)} reaberto.`);
    carregar();
  }

  useEffect(() => { carregar(); }, []);

  // OS com saldo em aberto (valor total menos o que já foi recebido)
  const ossComSaldo = useMemo(() => oss
    .map((o) => ({ ...o, saldo: Number(o.valor_total) - Number(o.desconto || 0) - soma(o.recebimentos || []) }))
    .filter((o) => o.saldo > 0.009), [oss]);

  const orcsAbertos = useMemo(() => orcs.map((o) => ({ ...o, total: totalOrcamento(o) })), [orcs]);

  // ---------- relatório ----------
  const [ini, fim] = intervalo(tipo, ref);
  const recP = recs.filter((r) => r.data >= ini && r.data <= fim);
  const saiP = saidas.filter((s) => s.data >= ini && s.data <= fim);
  const recebido = soma(recP);
  const totalSaidas = soma(saiP);
  const aReceber = soma(ossComSaldo.map((o) => ({ valor: o.saldo }))) + soma(orcsAbertos.map((o) => ({ valor: o.total })));
  const nomeTipo = tipo === 'dia' ? 'diário' : tipo === 'mes' ? 'mensal' : 'semanal';
  const rotuloPeriodo = tipo === 'dia'
    ? dataBR(ini)
    : tipo === 'mes'
      ? new Date(ini + 'T00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      : `${dataBR(ini)} a ${dataBR(fim)}`;

  function mudarPeriodo(n) {
    if (tipo === 'mes') {
      const d = new Date(ref + 'T00:00');
      return setRef(new Date(d.getFullYear(), d.getMonth() + n, 1).toLocaleDateString('en-CA'));
    }
    setRef(addDias(ref, n * (tipo === 'dia' ? 1 : 7)));
  }

  function textoRelatorio() {
    return [
      `Relatório ${nomeTipo} · ${rotuloPeriodo}`, '',
      `Recebido: ${fmt(recebido)}`,
      `Saídas: ${fmt(totalSaidas)}`,
      `Saldo: ${fmt(recebido - totalSaidas)}`,
      `A receber agora: ${fmt(aReceber)}`, '',
      'Entradas por forma de pagamento:',
      ...(somaPor(recP, 'forma_pagamento').map(([k, v]) => `- ${k}: ${fmt(v)}`)),
      '', 'Saídas por forma de pagamento:',
      ...(somaPor(saiP, 'forma_pagamento').map(([k, v]) => `- ${k}: ${fmt(v)}`)),
      '', 'Saídas por categoria:',
      ...(somaPor(saiP, 'categoria').map(([k, v]) => `- ${k}: ${fmt(v)}`)),
    ].join('\n');
  }

  async function copiarRelatorio() {
    try {
      await navigator.clipboard.writeText(textoRelatorio());
      setMsg('Relatório copiado.');
    } catch {
      setMsg('Não consegui copiar daqui. Use a exportação em CSV.');
    }
  }

  function exportarCsv() {
    const linhas = [
      ['tipo', 'data', 'cliente_ou_descricao', 'detalhe', 'valor'].map(csvCampo).join(';'),
      ...recP.map((r) => [ 'entrada', dataBR(r.data), r.clientes?.nome, `${r.forma_pagamento}${r.ordens_servico ? ` · OS #${r.ordens_servico.numero}` : ''}`, csvValor(r.valor) ].map(csvCampo).join(';')),
      ...saiP.map((s) => [ 'saida', dataBR(s.data), s.descricao, `${s.categoria} · ${s.forma_pagamento || 'sem forma'}`, csvValor(s.valor) ].map(csvCampo).join(';')),
    ];
    const blob = new Blob(['\ufeff' + linhas.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `financeiro-${ini}-a-${fim}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- entradas ----------
  async function lancarEntrada(e) {
    e.preventDefault();
    setErro(''); setMsg('');
    const valor = Number(rf.valor);
    if (!(valor > 0)) return setErro('Informe um valor maior que zero.');
    let clienteId = rf.cliente_id;
    const osId = rf.os_id || null;
    if (osId) {
      const os = ossComSaldo.find((o) => o.id === osId);
      if (!os) return setErro('Essa OS não tem mais saldo em aberto.');
      if (valor > os.saldo + 0.001) return setErro(`O valor passa do saldo da OS (${fmt(os.saldo)}).`);
      clienteId = os.cliente_id;
    }
    if (!clienteId) return setErro('Escolha o cliente ou uma OS.');
    setEnviando(true);
    const { error } = await supabase.from('recebimentos').insert({
      cliente_id: clienteId, os_id: osId, valor, data: rf.data || hojeISO(), forma_pagamento: rf.forma,
    });
    setEnviando(false);
    if (error) return setErro(erroLegivel(error));
    setRf({ data: hojeISO(), cliente_id: '', os_id: '', valor: '', forma: 'Pix' });
    setMsg('Entrada lançada.');
    carregar();
  }

  // ---------- saídas ----------
  async function lancarSaida(e) {
    e.preventDefault();
    setErro(''); setMsg('');
    const valor = Number(sf.valor);
    if (!sf.descricao.trim()) return setErro('Descreva a saída.');
    if (!(valor > 0)) return setErro('Informe um valor maior que zero.');
    if (sf.arquivo && sf.arquivo.size > LIMITE_ARQUIVO) return setErro('O comprovante passa de 10 MB.');
    setEnviando(true);
    try {
      let comprovante_path = null;
      if (sf.arquivo) {
        const nome = sf.arquivo.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const caminho = `${crypto.randomUUID()}-${nome}`;
        const { error: errUp } = await supabase.storage.from('comprovantes').upload(caminho, sf.arquivo, { contentType: sf.arquivo.type });
        if (errUp) throw errUp;
        comprovante_path = caminho;
      }
      const { error } = await supabase.from('saidas').insert({
        data: sf.data || hojeISO(), descricao: sf.descricao.trim(), categoria: sf.categoria, forma_pagamento: sf.forma, valor, comprovante_path,
      });
      if (error) throw error;
      setSf({ data: hojeISO(), descricao: '', categoria: 'Outros', forma: 'Pix', valor: '', arquivo: null });
      e.target.reset();
      setMsg('Saída lançada.');
      carregar();
    } catch (err) {
      setErro(erroLegivel(err));
    } finally {
      setEnviando(false);
    }
  }

  async function abrirComprovante(s) {
    const { data, error } = await supabase.storage.from('comprovantes').createSignedUrl(s.comprovante_path, 300);
    if (error) return setErro(erroLegivel(error));
    setLinks((l) => ({ ...l, [s.id]: data.signedUrl }));
  }

  // ---------- exclusões (dono) com confirmação em dois cliques ----------
  async function excluir(tabela, id) {
    const chave = `${tabela}-${id}`;
    if (armado !== chave) {
      setArmado(chave);
      setTimeout(() => setArmado((a) => (a === chave ? null : a)), 3000);
      return;
    }
    const { error } = await supabase.from(tabela).delete().eq('id', id);
    if (error) return setErro(erroLegivel(error));
    setArmado(null);
    carregar();
  }

  // ---------- cobrança ----------
  const cobrancas = ossComSaldo
    .filter((o) => o.status === 'concluido' && diasDesde(o.data) >= diasCobranca)
    .sort((a, b) => b.saldo - a.saldo);
  const orcamentosParados = orcsAbertos.filter((o) => diasDesde(o.data) >= diasCobranca);

  function mensagemCobranca(o) {
    return `Olá, ${o.clientes?.nome || ''}! Tudo bem? Passando para lembrar do saldo de ${fmt(o.saldo)} referente à OS nº ${o.numero}. Qualquer dúvida, é só responder. Obrigado!`;
  }

  function lancarDaCobranca(o) {
    setRf({ data: hojeISO(), cliente_id: o.cliente_id, os_id: o.id, valor: o.saldo.toFixed(2), forma: 'Pix' });
    setSubaba('entradas');
  }

  // ---------- impressão do relatório ----------
  if (imprimindo) {
    const linhasSoma = (arr, chave) => somaPor(arr, chave).map(([k, v]) => (
      <tr key={k}><td>{k}</td><td className="num">{fmt(v)}</td></tr>
    ));
    return (
      <div>
        <div className="linha no-print">
          <button className="btn" onClick={() => window.print()}>Imprimir</button>
          <button className="btn btn-sec" onClick={() => setImprimindo(false)}>Voltar</button>
        </div>
        <div className="print-area card">
          <div className="cab-impressao">
            <div>
              <h2>Suspensões Tranquilão</h2>
              <div className="muted">Relatório {nomeTipo}</div>
            </div>
            <div className="direita"><div>Período: {rotuloPeriodo}</div></div>
          </div>

          <table className="tabela-impressao">
            <tbody>
              <tr><td>Recebido</td><td className="num">{fmt(recebido)}</td></tr>
              <tr><td>Saídas</td><td className="num">{fmt(totalSaidas)}</td></tr>
              <tr><td><strong>Saldo do período</strong></td><td className="num"><strong>{fmt(recebido - totalSaidas)}</strong></td></tr>
              <tr><td>A receber agora (OS e orçamentos em aberto)</td><td className="num">{fmt(aReceber)}</td></tr>
            </tbody>
          </table>

          <h2 className="sec">Entradas por forma de pagamento</h2>
          <table className="tabela-impressao"><tbody>
            {linhasSoma(recP, 'forma_pagamento')}
            {recP.length === 0 && <tr><td className="muted">Nenhuma entrada no período.</td><td /></tr>}
          </tbody></table>

          <h2 className="sec">Saídas por forma de pagamento</h2>
          <table className="tabela-impressao"><tbody>
            {linhasSoma(saiP, 'forma_pagamento')}
            {saiP.length === 0 && <tr><td className="muted">Nenhuma saída no período.</td><td /></tr>}
          </tbody></table>

          <h2 className="sec">Saídas por categoria</h2>
          <table className="tabela-impressao"><tbody>
            {linhasSoma(saiP, 'categoria')}
            {saiP.length === 0 && <tr><td className="muted">Nenhuma saída no período.</td><td /></tr>}
          </tbody></table>

          <h2 className="sec">Detalhe das entradas</h2>
          <table className="tabela-impressao">
            <thead><tr><th>Data</th><th>Cliente</th><th>Forma</th><th className="num">Valor</th></tr></thead>
            <tbody>
              {recP.map((r) => (
                <tr key={r.id}>
                  <td>{dataBR(r.data)}</td><td>{r.clientes?.nome}</td><td>{r.forma_pagamento}</td><td className="num">{fmt(r.valor)}</td>
                </tr>
              ))}
              {recP.length === 0 && <tr><td colSpan={4} className="muted">Nenhuma entrada no período.</td></tr>}
            </tbody>
          </table>

          <h2 className="sec">Detalhe das saídas</h2>
          <table className="tabela-impressao">
            <thead><tr><th>Data</th><th>Descrição</th><th>Forma</th><th className="num">Valor</th></tr></thead>
            <tbody>
              {saiP.map((s) => (
                <tr key={s.id}>
                  <td>{dataBR(s.data)}</td><td>{s.descricao} <span className="muted">· {s.categoria}</span></td><td>{s.forma_pagamento || 'sem forma'}</td><td className="num">{fmt(s.valor)}</td>
                </tr>
              ))}
              {saiP.length === 0 && <tr><td colSpan={4} className="muted">Nenhuma saída no período.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ---------- render ----------
  return (
    <div>
      <div className="subabas">
        {[
          ['relatorio', 'Relatório'],
          ['entradas', 'Entradas'],
          ['saidas', 'Saídas'],
          ['caixa', 'Caixa do dia'],
          ['faturas', 'Faturas'],
          ['cobranca', 'Cobrança'],
        ].map(([id, nome]) => (
          <button key={id} className={subaba === id ? 'aba on' : 'aba'} onClick={() => setSubaba(id)}>{nome}</button>
        ))}
      </div>

      {erro && <p className="erro">{erro}</p>}
      {msg && <p className="ok">{msg}</p>}

      {subaba === 'relatorio' && (
        <div>
          <div className="card">
            <div className="linha">
              <h2>Relatório · {rotuloPeriodo}</h2>
              <div className="acoes">
                <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  <option value="dia">Diário</option>
                  <option value="semana">Semanal</option>
                  <option value="mes">Mensal</option>
                </select>
                <button className="btn btn-sec" onClick={() => mudarPeriodo(-1)}>← Anterior</button>
                <button className="btn btn-sec" onClick={() => setRef(hojeISO())}>Hoje</button>
                <button className="btn btn-sec" onClick={() => mudarPeriodo(1)}>Próximo →</button>
              </div>
            </div>
            <div className="kpis">
              <div className="kpi">Recebido<b className="ok">{fmt(recebido)}</b></div>
              <div className="kpi">Saídas<b className="bad">{fmt(totalSaidas)}</b></div>
              <div className="kpi">Saldo do período<b className={recebido - totalSaidas >= 0 ? 'ok' : 'bad'}>{fmt(recebido - totalSaidas)}</b></div>
              <div className="kpi">A receber agora<b className="warn">{fmt(aReceber)}</b><span className="muted">OS com saldo e orçamentos em aberto</span></div>
            </div>
          </div>

          <div className="card">
            <h2>Entradas por forma de pagamento</h2>
            {somaPor(recP, 'forma_pagamento').length === 0 && <p className="vazio">Nenhuma entrada no período.</p>}
            {somaPor(recP, 'forma_pagamento').map(([k, v]) => (
              <div key={k} className="linha item"><span>{k}</span><span>{fmt(v)}</span></div>
            ))}
          </div>

          <div className="card">
            <h2>Saídas por forma de pagamento</h2>
            {somaPor(saiP, 'forma_pagamento').length === 0 && <p className="vazio">Nenhuma saída no período.</p>}
            {somaPor(saiP, 'forma_pagamento').map(([k, v]) => (
              <div key={k} className="linha item"><span>{k}</span><span>{fmt(v)}</span></div>
            ))}
          </div>

          <div className="card">
            <h2>Saídas por categoria</h2>
            {somaPor(saiP, 'categoria').length === 0 && <p className="vazio">Nenhuma saída no período.</p>}
            {somaPor(saiP, 'categoria').map(([k, v]) => (
              <div key={k} className="linha item"><span>{k}</span><span>{fmt(v)}</span></div>
            ))}
          </div>

          <div className="card">
            <div className="linha">
              <h2>Exportar</h2>
              <div className="acoes">
                <button className="btn" onClick={() => setImprimindo(true)}>Imprimir relatório</button>
                <button className="btn btn-sec" onClick={copiarRelatorio}>Copiar texto</button>
                <button className="btn" onClick={exportarCsv}>Baixar CSV</button>
              </div>
            </div>
            <p className="muted">O CSV abre no Excel e no Google Planilhas. Valores com vírgula decimal.</p>
          </div>
        </div>
      )}

      {subaba === 'faturas' && (() => {
        if (imprimirFatura) {
          const f = imprimirFatura;
          const ossF = faturaOss.filter((o) => o.fatura_id === f.id).sort((a, b) => (a.concluido_em || a.data) < (b.concluido_em || b.data) ? -1 : 1);
          const totalF = ossF.reduce((s, o) => s + Number(o.valor_total) - Number(o.desconto || 0), 0);
          const pagoF = soma(recs.filter((r) => r.fatura_id === f.id));
          return (
            <div>
              <div className="linha no-print">
                <button className="btn" onClick={() => window.print()}>Imprimir</button>
                <button className="btn btn-sec" onClick={() => setImprimirFatura(null)}>Voltar</button>
              </div>
              <div className="print-area card">
                <div className="cab-impressao">
                  <div>
                    <h2>Suspensões Tranquilão</h2>
                    <div className="muted">Fatura nº {f.numero}</div>
                  </div>
                  <div className="direita">
                    <div>Cliente: {f.clientes?.nome}</div>
                    <div>Período: {dataBR(f.periodo_inicio)} a {dataBR(f.periodo_fim)}</div>
                    <div>Vencimento: {dataBR(f.vencimento)}</div>
                  </div>
                </div>
                <table className="tabela-impressao">
                  <thead><tr><th>Data</th><th>OS</th><th>Veículo</th><th className="num">Valor</th></tr></thead>
                  <tbody>
                    {ossF.map((o) => (
                      <tr key={o.id}>
                        <td>{dataBR(o.concluido_em || o.data)}</td>
                        <td>#{o.numero}</td>
                        <td>{o.veiculos ? `${o.veiculos.placa || 's/ placa'} ${o.veiculos.modelo || ''}` : '—'}</td>
                        <td className="num">{fmt(Number(o.valor_total) - Number(o.desconto || 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td colSpan={3}><strong>Total</strong></td><td className="num"><strong>{fmt(totalF)}</strong></td></tr>
                    <tr><td colSpan={3}>Já recebido</td><td className="num">{fmt(pagoF)}</td></tr>
                    <tr><td colSpan={3}><strong>Saldo</strong></td><td className="num"><strong>{fmt(totalF - pagoF)}</strong></td></tr>
                  </tfoot>
                </table>
              </div>
            </div>
          );
        }
        const faturados = clientes.filter((c) => c.faturado);
        const hoje = hojeISO();
        return (
          <div>
            <div className="card">
              <h2>Gerar fatura da quinzena</h2>
              {faturados.length === 0 && <p className="muted">Nenhum cliente marcado como faturado. Marque em Clientes.</p>}
              <div className="linha">
                <label>Cliente
                  <select value={novaFatura.cliente_id} onChange={(e) => setNovaFatura({ ...novaFatura, cliente_id: e.target.value })}>
                    <option value="">Selecione...</option>
                    {faturados.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                </label>
                <label>Qualquer dia da quinzena <input type="date" value={novaFatura.data} onChange={(e) => setNovaFatura({ ...novaFatura, data: e.target.value })} /></label>
                <button className="btn" onClick={gerarFatura}>Gerar fatura</button>
              </div>
              <p className="muted">Junta as OS concluídas do cliente na quinzena (1 a 15, ou 16 até o fim do mês). Vence 15 dias depois do fim da quinzena.</p>
            </div>

            <div className="card">
              <h2>Faturas</h2>
              {faturas.length === 0 && <p className="muted">Nenhuma fatura ainda.</p>}
              {faturas.length > 0 && (() => {
                const porCliente = {};
                faturas.forEach((f) => {
                  const ossF = faturaOss.filter((o) => o.fatura_id === f.id);
                  const total = ossF.reduce((s, o) => s + Number(o.valor_total) - Number(o.desconto || 0), 0);
                  const saldo = total - soma(recs.filter((r) => r.fatura_id === f.id));
                  if (saldo <= 0) return;
                  const nome = f.clientes?.nome || '—';
                  if (!porCliente[nome]) porCliente[nome] = { total: 0, qtd: 0 };
                  porCliente[nome].total += saldo;
                  porCliente[nome].qtd += 1;
                });
                const linhas = Object.entries(porCliente).sort((a, b) => b[1].total - a[1].total);
                const totalGeral = linhas.reduce((s, [, v]) => s + v.total, 0);
                return (
                  <div className="item">
                    <strong>Em aberto por cliente</strong>
                    {linhas.length === 0 && <p className="muted">Nenhum valor em aberto.</p>}
                    {linhas.map(([nome, v]) => (
                      <div key={nome} className="linha">
                        <span>{nome} <span className="muted">· {v.qtd} fatura(s)</span></span>
                        <strong>{fmt(v.total)}</strong>
                      </div>
                    ))}
                    {linhas.length > 0 && <div className="linha"><strong>Total em aberto</strong><strong>{fmt(totalGeral)}</strong></div>}
                  </div>
                );
              })()}
              {faturas.length > 0 && (
                <div className="linha">
                  <label>Mostrar
                    <select value={filtroFatura} onChange={(e) => setFiltroFatura(e.target.value)}>
                      <option value="abertas">Somente em aberto</option>
                      <option value="todas">Todas</option>
                    </select>
                  </label>
                  <label>Cliente
                    <select value={clienteFatura} onChange={(e) => setClienteFatura(e.target.value)}>
                      <option value="">Todos</option>
                      {clientes.filter((c) => faturas.some((f) => f.cliente_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                    </select>
                  </label>
                </div>
              )}
              {faturas.filter((f) => {
                if (clienteFatura && f.cliente_id !== clienteFatura) return false;
                if (filtroFatura === 'todas') return true;
                const ossF = faturaOss.filter((o) => o.fatura_id === f.id);
                const total = ossF.reduce((s, o) => s + Number(o.valor_total) - Number(o.desconto || 0), 0);
                return total - soma(recs.filter((r) => r.fatura_id === f.id)) > 0;
              }).length === 0 && faturas.length > 0 && <p className="muted">Nenhuma fatura com esse filtro.</p>}
              {faturas.filter((f) => {
                if (clienteFatura && f.cliente_id !== clienteFatura) return false;
                if (filtroFatura === 'todas') return true;
                const ossF = faturaOss.filter((o) => o.fatura_id === f.id);
                const total = ossF.reduce((s, o) => s + Number(o.valor_total) - Number(o.desconto || 0), 0);
                return total - soma(recs.filter((r) => r.fatura_id === f.id)) > 0;
              }).map((f) => {
                const ossF = faturaOss.filter((o) => o.fatura_id === f.id);
                const total = ossF.reduce((s, o) => s + Number(o.valor_total) - Number(o.desconto || 0), 0);
                const pago = soma(recs.filter((r) => r.fatura_id === f.id));
                const saldo = total - pago;
                const vencida = saldo > 0 && f.vencimento < hoje;
                return (
                  <div key={f.id} className="item">
                    <div className="linha">
                      <div>
                        <strong>Fatura nº {f.numero} · {f.clientes?.nome}</strong>
                        <div className="muted">{dataBR(f.periodo_inicio)} a {dataBR(f.periodo_fim)} · vence {dataBR(f.vencimento)} · {ossF.length} OS</div>
                        <div>Total {fmt(total)} · recebido {fmt(pago)} · saldo {fmt(saldo)}</div>
                      </div>
                      <div>
                        {saldo <= 0
                          ? <span className="tag ok">Paga</span>
                          : vencida
                            ? <span className="tag" style={{ color: '#d00000', borderColor: '#d00000' }}>Vencida</span>
                            : <span className="tag warn">Em aberto</span>}
                      </div>
                    </div>
                    <div className="acoes">
                      <button className="btn btn-sec" onClick={() => setImprimirFatura(f)}>Imprimir</button>
                      {saldo > 0 && (
                        <button className="btn" onClick={() => setRecebendo({ fatura: f, valor: saldo.toFixed(2), forma: 'Pix', data: hojeISO() })}>Receber</button>
                      )}
                    </div>
                    {recebendo?.fatura.id === f.id && (
                      <div className="aprovacao">
                        <div className="grid">
                          <label>Valor (R$) <input type="text" inputMode="decimal" value={recebendo.valor} onChange={(e) => setRecebendo({ ...recebendo, valor: e.target.value })} /></label>
                          <label>Forma
                            <select value={recebendo.forma} onChange={(e) => setRecebendo({ ...recebendo, forma: e.target.value })}>
                              {FORMAS.map((x) => <option key={x}>{x}</option>)}
                            </select>
                          </label>
                          <label>Data <input type="date" value={recebendo.data} onChange={(e) => setRecebendo({ ...recebendo, data: e.target.value })} /></label>
                        </div>
                        <p className="muted">Pode ser parcial. O valor é distribuído nas OS da fatura, da mais antiga para a mais nova.</p>
                        <div className="linha">
                          <button className="btn" onClick={receberFatura}>Confirmar recebimento</button>
                          <button className="btn btn-sec" onClick={() => setRecebendo(null)}>Cancelar</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {subaba === 'caixa' && (() => {
        const fechamento = fechamentos.find((f) => f.data === caixaDia);
        const totRec = soma(recs.filter((r) => r.data === caixaDia));
        const totSai = soma(saidas.filter((s) => s.data === caixaDia));
        return (
          <div className="card">
            <div className="linha">
              <h2>Caixa do dia</h2>
              <label>Dia <input type="date" value={caixaDia} onChange={(e) => setCaixaDia(e.target.value)} /></label>
              <span className={`tag ${fechamento ? 'ok' : 'warn'}`}>{fechamento ? 'Caixa fechado' : 'Caixa aberto'}</span>
            </div>
            <div className="linha item"><span>Recebido</span><strong>{fmt(fechamento ? fechamento.total_recebido : totRec)}</strong></div>
            <div className="linha item"><span>Saídas</span><strong>{fmt(fechamento ? fechamento.total_saidas : totSai)}</strong></div>
            <div className="linha item">
              <strong>Saldo do dia</strong>
              <strong>{fmt((fechamento ? fechamento.total_recebido : totRec) - (fechamento ? fechamento.total_saidas : totSai))}</strong>
            </div>
            {fechamento && (
              <p className="muted">
                Fechado em {new Date(fechamento.fechado_em).toLocaleString('pt-BR')}. Não é possível lançar, alterar ou apagar entradas e saídas deste dia.
              </p>
            )}
            {perfil.papel === 'dono' && !fechamento && (
              <button className="btn" onClick={fecharCaixa}>Fechar caixa do dia</button>
            )}
            {perfil.papel === 'dono' && fechamento && (
              <button className="btn btn-sec" onClick={reabrirCaixa}>Reabrir caixa</button>
            )}
            {!fechamento && <p className="muted">Ao fechar, os totais do dia são gravados e nada desse dia pode mais ser alterado.</p>}
          </div>
        );
      })()}

      {subaba === 'entradas' && (
        <div>
          <form className="card" onSubmit={lancarEntrada}>
            <h2>Nova entrada</h2>
            <div className="grid">
              <label>Data <input type="date" value={rf.data} onChange={(e) => setRf({ ...rf, data: e.target.value })} /></label>
              <label>OS com saldo (opcional)
                <select value={rf.os_id} onChange={(e) => {
                  const os = ossComSaldo.find((o) => o.id === e.target.value);
                  setRf({ ...rf, os_id: e.target.value, cliente_id: os ? os.cliente_id : rf.cliente_id, valor: os ? os.saldo.toFixed(2) : rf.valor });
                }}>
                  <option value="">Sem OS</option>
                  {ossComSaldo.map((o) => <option key={o.id} value={o.id}>#{o.numero} · {o.clientes?.nome} · saldo {fmt(o.saldo)}</option>)}
                </select>
              </label>
              <label>Cliente
                <select value={rf.cliente_id} onChange={(e) => setRf({ ...rf, cliente_id: e.target.value })} disabled={!!rf.os_id}>
                  <option value="">Selecione...</option>
                  {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </label>
              <label>Valor (R$) <input type="number" step="0.01" min="0" value={rf.valor} onChange={(e) => setRf({ ...rf, valor: e.target.value })} required /></label>
              <label>Forma
                <select value={rf.forma} onChange={(e) => setRf({ ...rf, forma: e.target.value })}>
                  {FORMAS.map((f) => <option key={f}>{f}</option>)}
                </select>
              </label>
            </div>
            <div className="linha"><button className="btn" type="submit" disabled={enviando}>Lançar entrada</button></div>
          </form>

          <div className="card">
            <h2>Entradas</h2>
            {recs.length === 0 && <p className="vazio">Nenhuma entrada lançada.</p>}
            {recs.map((r) => (
              <div key={r.id} className="item linha">
                <div>
                  <strong>{r.clientes?.nome}</strong>
                  <div className="muted">{dataBR(r.data)} · {r.forma_pagamento}{r.ordens_servico ? ` · OS #${r.ordens_servico.numero}` : ''}</div>
                </div>
                <div className="acoes">
                  <span className="ok">{fmt(r.valor)}</span>
                  {perfil.papel === 'dono' && (
                    <button className={armado === `recebimentos-${r.id}` ? 'btn btn-perigo' : 'btn btn-sec'} onClick={() => excluir('recebimentos', r.id)}>
                      {armado === `recebimentos-${r.id}` ? 'Confirmar' : 'Excluir'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subaba === 'saidas' && (
        <div>
          <form className="card" onSubmit={lancarSaida}>
            <h2>Nova saída</h2>
            <div className="grid">
              <label>Data <input type="date" value={sf.data} onChange={(e) => setSf({ ...sf, data: e.target.value })} /></label>
              <label className="largo">Descrição <input value={sf.descricao} onChange={(e) => setSf({ ...sf, descricao: e.target.value })} placeholder="Ex.: compra de amortecedores" required /></label>
              <label>Categoria
                <select value={sf.categoria} onChange={(e) => setSf({ ...sf, categoria: e.target.value })}>
                  {CATEGORIAS.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label>Forma de pagamento
                <select value={sf.forma} onChange={(e) => setSf({ ...sf, forma: e.target.value })}>
                  {FORMAS.map((f) => <option key={f}>{f}</option>)}
                </select>
              </label>
              <label>Valor (R$) <input type="number" step="0.01" min="0" value={sf.valor} onChange={(e) => setSf({ ...sf, valor: e.target.value })} required /></label>
              <label>Comprovante (foto ou PDF)
                <input type="file" accept="image/*,application/pdf" onChange={(e) => setSf({ ...sf, arquivo: e.target.files[0] || null })} />
              </label>
            </div>
            <div className="linha"><button className="btn" type="submit" disabled={enviando}>{enviando ? 'Enviando...' : 'Lançar saída'}</button></div>
          </form>

          <div className="card">
            <h2>Saídas</h2>
            {saidas.length === 0 && <p className="vazio">Nenhuma saída lançada.</p>}
            {saidas.map((s) => (
              <div key={s.id} className="item linha">
                <div>
                  <strong>{s.descricao}</strong>
                  <div className="muted">{dataBR(s.data)} · {s.forma_pagamento || 'sem forma'} · {s.categoria}</div>
                  {s.comprovante_path && (
                    links[s.id]
                      ? <a href={links[s.id]} target="_blank" rel="noreferrer">Abrir comprovante</a>
                      : <button className="btn btn-sec" onClick={() => abrirComprovante(s)}>Ver comprovante</button>
                  )}
                </div>
                <div className="acoes">
                  <span className="bad">{fmt(s.valor)}</span>
                  {perfil.papel === 'dono' && (
                    <button className={armado === `saidas-${s.id}` ? 'btn btn-perigo' : 'btn btn-sec'} onClick={() => excluir('saidas', s.id)}>
                      {armado === `saidas-${s.id}` ? 'Confirmar' : 'Excluir'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subaba === 'cobranca' && (
        <div>
          <div className="card">
            <div className="linha">
              <h2>Lembretes de cobrança</h2>
              <label className="inline">Avisar após
                <select value={diasCobranca} onChange={(e) => setDiasCobranca(Number(e.target.value))}>
                  <option value={3}>3 dias</option>
                  <option value={7}>7 dias</option>
                  <option value={15}>15 dias</option>
                </select>
              </label>
            </div>
            <h2 className="sec">OS concluídas com saldo</h2>
            {cobrancas.length === 0 && <p className="vazio">Nenhuma OS concluída com saldo nesse prazo.</p>}
            {cobrancas.map((o) => {
              const link = linkWhatsApp(o.clientes?.telefone, mensagemCobranca(o));
              return (
                <div key={o.id} className="item linha">
                  <div>
                    <strong>OS #{o.numero} · {o.clientes?.nome}</strong>
                    <div className="muted">Concluída há {diasDesde(o.data)} dias · saldo {fmt(o.saldo)}</div>
                  </div>
                  <div className="acoes">
                    {link && <a className="btn btn-sec" href={link} target="_blank" rel="noreferrer">Lembrar no WhatsApp</a>}
                    <button className="btn" onClick={() => lancarDaCobranca(o)}>Lançar pagamento</button>
                  </div>
                </div>
              );
            })}

            <h2 className="sec">Orçamentos sem resposta</h2>
            {orcamentosParados.length === 0 && <p className="vazio">Nenhum orçamento parado nesse prazo.</p>}
            {orcamentosParados.map((o) => {
              const link = linkWhatsApp(o.clientes?.telefone, `Olá, ${o.clientes?.nome || ''}! Tudo bem? Passando para saber se você conseguiu avaliar o orçamento nº ${o.numero} de ${fmt(o.total)}. Qualquer dúvida, é só responder.`);
              return (
                <div key={o.id} className="item linha">
                  <div>
                    <strong>Orçamento #{o.numero} · {o.clientes?.nome}</strong>
                    <div className="muted">Enviado há {diasDesde(o.data)} dias · {fmt(o.total)}</div>
                  </div>
                  <div className="acoes">
                    {link && <a className="btn btn-sec" href={link} target="_blank" rel="noreferrer">Perguntar no WhatsApp</a>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
