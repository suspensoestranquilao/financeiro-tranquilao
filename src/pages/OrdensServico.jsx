import { useEffect, useState } from 'react';
import { supabase, fmt, hojeISO, dataBR, erroLegivel } from '../supabase.js';

const STATUS = {
  orcado: 'Orçado',
  em_execucao: 'Em execução',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

const vazio = { cliente_id: '', veiculo_id: '', descricao: '', valor_total: '', data: hojeISO() };

export default function OrdensServico({ perfil }) {
  const [clientes, setClientes] = useState([]);
  const [veiculos, setVeiculos] = useState([]);
  const [ordens, setOrdens] = useState([]);
  const [form, setForm] = useState(vazio);
  const [filtroStatus, setFiltroStatus] = useState('ativas');
  const [erro, setErro] = useState('');

  async function carregar() {
    const [c, v, o] = await Promise.all([
      supabase.from('clientes').select('id, nome').order('nome'),
      supabase.from('veiculos').select('id, cliente_id, placa, modelo'),
      supabase.from('ordens_servico').select('*, clientes(nome), veiculos(placa, modelo)').order('created_at', { ascending: false }),
    ]);
    const primeiroErro = c.error || v.error || o.error;
    if (primeiroErro) return setErro(erroLegivel(primeiroErro));
    setClientes(c.data);
    setVeiculos(v.data);
    setOrdens(o.data);
  }

  useEffect(() => { carregar(); }, []);

  async function criarOS(e) {
    e.preventDefault();
    setErro('');
    const valor = Number(form.valor_total);
    if (!form.cliente_id || !form.descricao.trim() || !(valor >= 0)) {
      return setErro('Escolha o cliente, descreva o serviço e informe o valor.');
    }
    const { error } = await supabase.from('ordens_servico').insert({
      cliente_id: form.cliente_id,
      veiculo_id: form.veiculo_id || null,
      descricao: form.descricao.trim(),
      valor_total: valor,
      data: form.data || hojeISO(),
    });
    if (error) return setErro(erroLegivel(error));
    setForm(vazio);
    carregar();
  }

  async function mudarStatus(os, status) {
    const { error } = await supabase.from('ordens_servico').update({ status }).eq('id', os.id);
    if (error) return setErro(erroLegivel(error));
    carregar();
  }

  async function excluirOS(os) {
    const { error } = await supabase.from('ordens_servico').delete().eq('id', os.id);
    if (error) return setErro(erroLegivel(error));
    carregar();
  }

  const veiculosDoCliente = veiculos.filter((v) => v.cliente_id === form.cliente_id);

  const listaFiltrada = ordens.filter((o) => {
    if (filtroStatus === 'todas') return true;
    if (filtroStatus === 'ativas') return o.status === 'orcado' || o.status === 'em_execucao';
    return o.status === filtroStatus;
  });

  return (
    <div>
      <form className="card" onSubmit={criarOS}>
        <h2>Nova ordem de serviço</h2>
        <div className="grid">
          <label>Cliente
            <select value={form.cliente_id} onChange={(e) => setForm({ ...form, cliente_id: e.target.value, veiculo_id: '' })} required>
              <option value="">Selecione...</option>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </label>
          <label>Veículo
            <select value={form.veiculo_id} onChange={(e) => setForm({ ...form, veiculo_id: e.target.value })} disabled={!form.cliente_id}>
              <option value="">Sem veículo</option>
              {veiculosDoCliente.map((v) => <option key={v.id} value={v.id}>{v.placa || 's/ placa'} {v.modelo ? `· ${v.modelo}` : ''}</option>)}
            </select>
          </label>
          <label className="largo">Serviço
            <input value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} placeholder="Ex.: troca de amortecedor dianteiro" required />
          </label>
          <label>Valor (R$)
            <input type="number" step="0.01" min="0" value={form.valor_total} onChange={(e) => setForm({ ...form, valor_total: e.target.value })} required />
          </label>
          <label>Data
            <input type="date" value={form.data} onChange={(e) => setForm({ ...form, data: e.target.value })} />
          </label>
        </div>
        <div className="linha">
          <button className="btn" type="submit">Criar ordem</button>
        </div>
      </form>

      {erro && <p className="erro">{erro}</p>}

      <div className="card">
        <div className="linha">
          <h2>Ordens ({listaFiltrada.length})</h2>
          <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
            <option value="ativas">Em aberto</option>
            <option value="todas">Todas</option>
            {Object.entries(STATUS).map(([k, nome]) => <option key={k} value={k}>{nome}</option>)}
          </select>
        </div>
        {listaFiltrada.length === 0 && <p className="vazio">Nenhuma ordem nesse filtro.</p>}
        {listaFiltrada.map((o) => (
          <div key={o.id} className="item">
            <div className="linha">
              <div>
                <strong>#{o.numero} · {o.clientes?.nome}</strong>
                <div>{o.descricao}</div>
                <div className="muted">
                  {o.veiculos ? `${o.veiculos.placa || 's/ placa'} ${o.veiculos.modelo || ''} · ` : ''}
                  {dataBR(o.data)} · {fmt(o.valor_total)}
                </div>
              </div>
              <div className="acoes">
                <select value={o.status} onChange={(e) => mudarStatus(o, e.target.value)}>
                  {Object.entries(STATUS).map(([k, nome]) => <option key={k} value={k}>{nome}</option>)}
                </select>
                {perfil.papel === 'dono' && (
                  <button className="btn btn-sec" onClick={() => excluirOS(o)}>Excluir</button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
