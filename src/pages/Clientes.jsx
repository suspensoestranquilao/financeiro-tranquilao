import { useEffect, useState } from 'react';
import { supabase, erroLegivel } from '../supabase.js';

const vazio = { nome: '', telefone: '', observacoes: '' };

export default function Clientes({ perfil }) {
  const [clientes, setClientes] = useState([]);
  const [veiculos, setVeiculos] = useState([]);
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState(vazio);
  const [editandoId, setEditandoId] = useState(null);
  const [novoVeiculo, setNovoVeiculo] = useState({}); // { [clienteId]: { placa, modelo } }
  const [erro, setErro] = useState('');

  async function carregar() {
    const [c, v] = await Promise.all([
      supabase.from('clientes').select('*').order('nome'),
      supabase.from('veiculos').select('*').order('created_at'),
    ]);
    if (c.error || v.error) return setErro(erroLegivel(c.error || v.error));
    setClientes(c.data);
    setVeiculos(v.data);
  }

  useEffect(() => { carregar(); }, []);

  async function salvarCliente(e) {
    e.preventDefault();
    setErro('');
    const payload = { nome: form.nome.trim(), telefone: form.telefone.trim() || null, observacoes: form.observacoes.trim() || null };
    if (!payload.nome) return setErro('Informe o nome do cliente.');
    const req = editandoId
      ? supabase.from('clientes').update(payload).eq('id', editandoId)
      : supabase.from('clientes').insert(payload);
    const { error } = await req;
    if (error) return setErro(erroLegivel(error));
    setForm(vazio);
    setEditandoId(null);
    carregar();
  }

  function editar(c) {
    setEditandoId(c.id);
    setForm({ nome: c.nome, telefone: c.telefone || '', observacoes: c.observacoes || '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function excluirCliente(c) {
    if (!c.__armado) {
      setClientes((lista) => lista.map((x) => (x.id === c.id ? { ...x, __armado: true } : x)));
      setTimeout(() => setClientes((lista) => lista.map((x) => (x.id === c.id ? { ...x, __armado: false } : x))), 3000);
      return;
    }
    const { error } = await supabase.from('clientes').delete().eq('id', c.id);
    if (error) return setErro(erroLegivel(error));
    carregar();
  }

  async function adicionarVeiculo(clienteId) {
    const dados = novoVeiculo[clienteId] || {};
    if (!dados.placa && !dados.modelo) return;
    const { error } = await supabase.from('veiculos').insert({
      cliente_id: clienteId,
      placa: dados.placa?.toUpperCase().trim() || null,
      modelo: dados.modelo?.trim() || null,
    });
    if (error) return setErro(erroLegivel(error));
    setNovoVeiculo((s) => ({ ...s, [clienteId]: {} }));
    carregar();
  }

  const termo = busca.trim().toLowerCase();
  const filtrados = clientes.filter(
    (c) => !termo || c.nome.toLowerCase().includes(termo) || (c.telefone || '').includes(termo)
  );

  return (
    <div>
      <form className="card" onSubmit={salvarCliente}>
        <h2>{editandoId ? 'Editar cliente' : 'Novo cliente'}</h2>
        <div className="grid">
          <label>Nome <input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} required /></label>
          <label>Telefone <input value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} /></label>
          <label className="largo">Observações <input value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} /></label>
        </div>
        <div className="linha">
          <button className="btn" type="submit">{editandoId ? 'Salvar alterações' : 'Cadastrar cliente'}</button>
          {editandoId && <button className="btn btn-sec" type="button" onClick={() => { setEditandoId(null); setForm(vazio); }}>Cancelar</button>}
        </div>
      </form>

      {erro && <p className="erro">{erro}</p>}

      <div className="card">
        <div className="linha">
          <h2>Clientes ({filtrados.length})</h2>
          <input className="busca" placeholder="Buscar por nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        {filtrados.length === 0 && <p className="vazio">Nenhum cliente encontrado.</p>}
        {filtrados.map((c) => (
          <div key={c.id} className="item">
            <div className="linha">
              <div>
                <strong>{c.nome}</strong>
                <div className="muted">{c.telefone || 'Sem telefone'}{c.observacoes ? ` · ${c.observacoes}` : ''}</div>
              </div>
              <div className="acoes">
                <button className="btn btn-sec" onClick={() => editar(c)}>Editar</button>
                {perfil.papel === 'dono' && (
                  <button className={c.__armado ? 'btn btn-perigo' : 'btn btn-sec'} onClick={() => excluirCliente(c)}>
                    {c.__armado ? 'Confirmar exclusão' : 'Excluir'}
                  </button>
                )}
              </div>
            </div>

            <div className="veiculos">
              {veiculos.filter((v) => v.cliente_id === c.id).map((v) => (
                <span key={v.id} className="tag">{v.placa || 's/ placa'} {v.modelo ? `· ${v.modelo}` : ''}</span>
              ))}
              <div className="linha pequeno">
                <input placeholder="Placa" value={novoVeiculo[c.id]?.placa || ''} onChange={(e) => setNovoVeiculo((s) => ({ ...s, [c.id]: { ...s[c.id], placa: e.target.value } }))} />
                <input placeholder="Modelo" value={novoVeiculo[c.id]?.modelo || ''} onChange={(e) => setNovoVeiculo((s) => ({ ...s, [c.id]: { ...s[c.id], modelo: e.target.value } }))} />
                <button className="btn btn-sec" onClick={() => adicionarVeiculo(c.id)}>Adicionar veículo</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
