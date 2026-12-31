import { useEffect, useState } from 'react';
import { supabase, fmt, hojeISO, dataBR, erroLegivel } from '../supabase.js';
import SeletorAmortecedor from '../components/SeletorAmortecedor.jsx';

const novoItem = () => ({ key: Math.random().toString(36).slice(2), descricao: '', quantidade: 1, valor_unitario: '' });
const NOVO_CLIENTE = '__novo__';
const vazio = () => ({
  id: null, cliente_id: '', veiculo_id: '', mecanico_id: '', agendado_para: '', observacoes: '', data: hojeISO(), validade: '', itens: [novoItem()],
  novo_nome: '', novo_telefone: '', novo_placa: '', novo_modelo: '',
});

const totalDe = (itens) =>
  (itens || []).reduce((s, i) => s + (Number(i.quantidade) || 0) * (Number(i.valor_unitario) || 0), 0);

export default function Orcamentos({ aoAprovar }) {
  const [clientes, setClientes] = useState([]);
  const [veiculos, setVeiculos] = useState([]);
  const [lista, setLista] = useState([]);
  const [filtro, setFiltro] = useState('abertos');
  const [form, setForm] = useState(null); // null = lista; objeto = editor
  const [impressao, setImpressao] = useState(null); // orçamento em visualização de impressão
  const [armadoId, setArmadoId] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [aprovando, setAprovando] = useState(null); // { orc, marcados: { [itemId]: bool } }
  const [mecanicos, setMecanicos] = useState([]);

  async function carregar() {
    const [c, v, o] = await Promise.all([
      supabase.from('clientes').select('id, nome, telefone').order('nome'),
      supabase.from('veiculos').select('id, cliente_id, placa, modelo'),
      supabase
        .from('orcamentos')
        .select('*, clientes(nome, telefone), veiculos(placa, modelo), orcamento_itens(*)')
        .order('created_at', { ascending: false }),
    ]);
    const primeiroErro = c.error || v.error || o.error;
    if (primeiroErro) return setErro(erroLegivel(primeiroErro));
    setClientes(c.data);
    setVeiculos(v.data);
    setLista(o.data);
    const { data: pf } = await supabase.from('mecanicos').select('id, nome').eq('ativo', true).order('nome');
    setMecanicos(pf || []);
  }

  useEffect(() => { carregar(); }, []);

  function editar(o) {
    setErro('');
    setForm({
      id: o.id,
      cliente_id: o.cliente_id,
      veiculo_id: o.veiculo_id || '',
      mecanico_id: o.mecanico_id || '',
      agendado_para: o.agendado_para || '',
      observacoes: o.observacoes || '',
      data: o.data,
      validade: o.validade || '',
      itens: (o.orcamento_itens || [])
        .sort((a, b) => a.ordem - b.ordem)
        .map((i) => ({ key: i.id, descricao: i.descricao, quantidade: i.quantidade, valor_unitario: i.valor_unitario })),
    });
  }

  function atualizarItem(key, campo, valor) {
    setForm((f) => ({ ...f, itens: f.itens.map((i) => (i.key === key ? { ...i, [campo]: valor } : i)) }));
  }

  function removerItem(key) {
    setForm((f) => ({ ...f, itens: f.itens.filter((i) => i.key !== key) }));
  }

  async function salvar(e) {
    e.preventDefault();
    setErro('');
    const itens = form.itens.filter((i) => i.descricao.trim());
    if (!form.cliente_id) return setErro('Escolha o cliente ou cadastre um novo.');
    if (form.cliente_id === NOVO_CLIENTE && !form.novo_nome.trim()) return setErro('Informe o nome do novo cliente.');
    if (itens.length === 0) return setErro('Inclua pelo menos um item no orçamento.');
    if (itens.some((i) => !(Number(i.quantidade) > 0) || !(Number(i.valor_unitario) >= 0))) {
      return setErro('Confira quantidade e valor de cada item.');
    }

    setSalvando(true);
    try {
      // Cliente novo: cadastra o cliente (e o veículo, se informado) antes do orçamento
      let clienteId = form.cliente_id;
      let veiculoId = form.veiculo_id || null;
      if (clienteId === NOVO_CLIENTE) {
        const { data: novo, error: errCli } = await supabase
          .from('clientes')
          .insert({ nome: form.novo_nome.trim(), telefone: form.novo_telefone.trim() || null })
          .select('id')
          .single();
        if (errCli) throw errCli;
        clienteId = novo.id;
        if (form.novo_placa.trim() || form.novo_modelo.trim()) {
          const { data: veic, error: errVeic } = await supabase
            .from('veiculos')
            .insert({ cliente_id: clienteId, placa: form.novo_placa.trim().toUpperCase() || null, modelo: form.novo_modelo.trim() || null })
            .select('id')
            .single();
          if (errVeic) throw errVeic;
          veiculoId = veic.id;
        }
      }
      const cabecalho = {
        cliente_id: clienteId,
        veiculo_id: veiculoId,
        mecanico_id: form.mecanico_id || null,
        agendado_para: form.agendado_para || null,
        observacoes: form.observacoes.trim() || null,
        data: form.data || hojeISO(),
        validade: form.validade || null,
      };
      let orcId = form.id;
      if (orcId) {
        const { error } = await supabase.from('orcamentos').update({ ...cabecalho, updated_at: new Date().toISOString() }).eq('id', orcId);
        if (error) throw error;
        // Itens são substituídos inteiros: mais simples e seguro que comparar linha a linha
        const { error: errDel } = await supabase.from('orcamento_itens').delete().eq('orcamento_id', orcId);
        if (errDel) throw errDel;
      } else {
        const { data, error } = await supabase.from('orcamentos').insert(cabecalho).select('id').single();
        if (error) throw error;
        orcId = data.id;
      }

      const { error: errIns } = await supabase.from('orcamento_itens').insert(
        itens.map((i, idx) => ({
          orcamento_id: orcId,
          descricao: i.descricao.trim(),
          quantidade: Number(i.quantidade),
          valor_unitario: Number(i.valor_unitario) || 0,
          ordem: idx,
        }))
      );
      if (errIns) throw errIns;

      setForm(null);
      carregar();
    } catch (err) {
      setErro(erroLegivel(err));
    } finally {
      setSalvando(false);
    }
  }

  function abrirAprovacao(o) {
    setErro('');
    setAprovando({ orc: o, marcados: Object.fromEntries((o.orcamento_itens || []).map((i) => [i.id, true])) });
  }

  async function confirmarAprovacao(o) {
    const executados = (o.orcamento_itens || []).filter((i) => aprovando?.marcados[i.id]).map((i) => i.id);
    if (executados.length === 0) return setErro('Marque pelo menos um item como executado.');
    setErro('');
    const { error } = await supabase.rpc('aprovar_orcamento', { p_id: o.id, p_executados: executados });
    if (error) return setErro(erroLegivel(error));
    setAprovando(null);
    carregar();
    aoAprovar?.();
  }

  async function excluir(o) {
    if (armadoId !== o.id) {
      setArmadoId(o.id);
      setTimeout(() => setArmadoId((atual) => (atual === o.id ? null : atual)), 3000);
      return;
    }
    const { error } = await supabase.from('orcamentos').delete().eq('id', o.id);
    if (error) return setErro(erroLegivel(error));
    setArmadoId(null);
    carregar();
  }

  // ---------- Visualização de impressão ----------
  if (impressao) {
    const o = impressao;
    const total = totalDe(o.orcamento_itens);
    return (
      <div>
        <div className="linha no-print">
          <button className="btn" onClick={() => window.print()}>Imprimir</button>
          <button className="btn btn-sec" onClick={() => setImpressao(null)}>Voltar</button>
        </div>
        <div className="print-area card">
          <div className="cab-impressao">
            <div>
              <h2>Suspensões Tranquilão</h2>
              <div className="muted">Orçamento nº {o.numero}</div>
            </div>
            <div className="direita">
              <div>Data: {dataBR(o.data)}</div>
              {o.validade && <div>Válido até: {dataBR(o.validade)}</div>}
            </div>
          </div>
          <div className="bloco-cliente">
            <strong>Cliente:</strong> {o.clientes?.nome}{o.clientes?.telefone ? ` · ${o.clientes.telefone}` : ''}
            {o.veiculos && <div><strong>Veículo:</strong> {o.veiculos.placa || 's/ placa'} {o.veiculos.modelo || ''}</div>}
          </div>
          <table className="tabela-impressao">
            <thead>
              <tr><th>Descrição</th><th className="num">Qtd</th><th className="num">Unit.</th><th className="num">Subtotal</th></tr>
            </thead>
            <tbody>
              {[...(o.orcamento_itens || [])].sort((a, b) => a.ordem - b.ordem).map((i) => (
                <tr key={i.id}>
                  <td>{i.descricao}</td>
                  <td className="num">{i.quantidade}</td>
                  <td className="num">{fmt(i.valor_unitario)}</td>
                  <td className="num">{fmt(i.quantidade * i.valor_unitario)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={3} className="num"><strong>Total</strong></td><td className="num"><strong>{fmt(total)}</strong></td></tr>
            </tfoot>
          </table>
          {o.observacoes && <p><strong>Observações:</strong> {o.observacoes}</p>}
          <p className="muted">Orçamento sujeito à aprovação do cliente.</p>
        </div>
      </div>
    );
  }

  // ---------- Editor ----------
  if (form) {
    const veiculosDoCliente = veiculos.filter((v) => v.cliente_id === form.cliente_id);
    return (
      <form className="card" onSubmit={salvar}>
        <h2>{form.id ? 'Editar orçamento' : 'Novo orçamento'}</h2>
        <div className="grid">
          <label>Cliente
            <select
              value={form.cliente_id}
              onChange={(e) => setForm({
                ...form,
                cliente_id: e.target.value,
                veiculo_id: '',
                novo_nome: form.novo_nome || '',
                novo_telefone: form.novo_telefone || '',
                novo_placa: form.novo_placa || '',
                novo_modelo: form.novo_modelo || '',
              })}
              required
            >
              <option value="">Selecione...</option>
              <option value={NOVO_CLIENTE}>+ Cadastrar novo cliente</option>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </label>
          <label>Veículo
            <select value={form.veiculo_id} onChange={(e) => setForm({ ...form, veiculo_id: e.target.value })} disabled={!form.cliente_id || form.cliente_id === NOVO_CLIENTE}>
              <option value="">Sem veículo</option>
              {veiculosDoCliente.map((v) => <option key={v.id} value={v.id}>{v.placa || 's/ placa'} {v.modelo ? `· ${v.modelo}` : ''}</option>)}
            </select>
          </label>
          <label>Agendado para
            <input type="date" value={form.agendado_para} onChange={(e) => setForm({ ...form, agendado_para: e.target.value })} />
          </label>
          <label>Mecânico
            <select value={form.mecanico_id} onChange={(e) => setForm({ ...form, mecanico_id: e.target.value })}>
              <option value="">Sem mecânico</option>
              {mecanicos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </label>
          <label>Data <input type="date" value={form.data} onChange={(e) => setForm({ ...form, data: e.target.value })} /></label>
          <label>Válido até <input type="date" value={form.validade} onChange={(e) => setForm({ ...form, validade: e.target.value })} /></label>
        </div>

        {form.cliente_id === NOVO_CLIENTE && (
          <div className="novo-cliente">
            <h2>Dados do novo cliente</h2>
            <div className="grid">
              <label>Nome *
                <input value={form.novo_nome} onChange={(e) => setForm({ ...form, novo_nome: e.target.value })} required />
              </label>
              <label>Telefone / WhatsApp
                <input value={form.novo_telefone} onChange={(e) => setForm({ ...form, novo_telefone: e.target.value })} placeholder="(11) 90000-0000" />
              </label>
              <label>Placa
                <input value={form.novo_placa} onChange={(e) => setForm({ ...form, novo_placa: e.target.value })} placeholder="ABC1D23" />
              </label>
              <label>Veículo / modelo
                <input value={form.novo_modelo} onChange={(e) => setForm({ ...form, novo_modelo: e.target.value })} placeholder="Gol 2014" />
              </label>
            </div>
            <p className="muted">O cliente e o veículo são salvos junto com o orçamento.</p>
          </div>
        )}

        <h2 className="sec">Itens</h2>
        {form.itens.map((i) => (
          <div key={i.key} className="linha-item">
            <input className="desc" placeholder="Descrição (ex.: amortecedor dianteiro)" value={i.descricao} onChange={(e) => atualizarItem(i.key, 'descricao', e.target.value)} />
            <input className="qtd" type="number" min="0.001" step="any" value={i.quantidade} onChange={(e) => atualizarItem(i.key, 'quantidade', e.target.value)} />
            <input className="unit" type="number" min="0" step="0.01" placeholder="Valor" value={i.valor_unitario} onChange={(e) => atualizarItem(i.key, 'valor_unitario', e.target.value)} />
            <span className="subtotal">{fmt((Number(i.quantidade) || 0) * (Number(i.valor_unitario) || 0))}</span>
            <button type="button" className="btn btn-sec" onClick={() => removerItem(i.key)} aria-label="Remover item">×</button>
          </div>
        ))}
        <SeletorAmortecedor
          onEscolher={({ descricao, valor }) => setForm((f) => ({
            ...f,
            itens: [...f.itens, { ...novoItem(), descricao, quantidade: 1, valor_unitario: valor }],
          }))}
        />

        <div className="linha">
          <button type="button" className="btn btn-sec" onClick={() => setForm((f) => ({ ...f, itens: [...f.itens, novoItem()] }))}>+ Adicionar item</button>
          <strong className="total">Total: {fmt(totalDe(form.itens))}</strong>
        </div>

        <label className="largo" style={{ marginTop: 12 }}>Observações
          <textarea value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} rows={2} />
        </label>

        {erro && <p className="erro">{erro}</p>}
        <div className="linha">
          <button className="btn" type="submit" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar orçamento'}</button>
          <button className="btn btn-sec" type="button" onClick={() => { setForm(null); setErro(''); }}>Cancelar</button>
        </div>
      </form>
    );
  }

  // ---------- Lista ----------
  const listaFiltrada = lista.filter((o) =>
    filtro === 'todos' ? true : filtro === 'abertos' ? o.status === 'aberto' : o.status === 'pago'
  );

  return (
    <div>
      <div className="linha">
        <h2>Orçamentos</h2>
        <div className="acoes">
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="abertos">Em aberto</option>
            <option value="pagos">Pagos</option>
            <option value="todos">Todos</option>
          </select>
          <button className="btn" onClick={() => { setErro(''); setForm(vazio()); }}>Novo orçamento</button>
        </div>
      </div>

      {erro && <p className="erro">{erro}</p>}
      {listaFiltrada.length === 0 && <p className="vazio">Nenhum orçamento neste filtro.</p>}

      {listaFiltrada.map((o) => {
        const total = totalDe(o.orcamento_itens);
        const aberto = o.status === 'aberto';
        const aprovado = o.status === 'aprovado';
        return (
          <div key={o.id} className="item">
            <div className="linha">
              <div>
                <strong>#{o.numero} · {o.clientes?.nome}</strong>
                <div className="muted">
                  {dataBR(o.data)}{o.validade ? ` · válido até ${dataBR(o.validade)}` : ''}
                  {o.veiculos ? ` · ${o.veiculos.placa || 's/ placa'} ${o.veiculos.modelo || ''}` : ''}
                  {o.mecanico_id ? ` · mecânico: ${mecanicos.find((m) => m.id === o.mecanico_id)?.nome || '—'}` : ''}
                  {o.agendado_para && o.status !== 'pago' ? ` · agendado para ${dataBR(o.agendado_para)}` : ''}
                </div>
                <div>
                  {fmt(total)}{' '}
                  {aberto && <span className="tag warn">Em aberto</span>}
                  {aprovado && <span className="tag ok">Aprovado · na aba de ordens de serviço</span>}
                  {o.status === 'pago' && <span className="tag ok">{`Pago em ${dataBR(o.pago_em)} (${o.forma_pagamento})`}</span>}
                </div>
              </div>
              <div className="acoes">
                <button className="btn btn-sec" onClick={() => setImpressao(o)}>Imprimir</button>
                {aberto && <button className="btn btn-sec" onClick={() => { setErro(''); editar(o); }}>Editar</button>}
                {aberto && <button className="btn" onClick={() => abrirAprovacao(o)}>Aprovado</button>}
                {aberto && (
                  <button className={armadoId === o.id ? 'btn btn-perigo' : 'btn btn-sec'} onClick={() => excluir(o)}>
                    {armadoId === o.id ? 'Confirmar exclusão' : 'Recusar e excluir'}
                  </button>
                )}
              </div>
            </div>

            {aprovando?.orc.id === o.id && (
              <div className="aprovacao">
                <h2>Quais itens foram executados?</h2>
                <p className="muted">Desmarque os itens que não foram feitos. Eles ficam como pendentes na ordem de serviço.</p>
                {[...(o.orcamento_itens || [])].sort((a, b) => a.ordem - b.ordem).map((i) => (
                  <label key={i.id} className="check-item">
                    <input
                      type="checkbox"
                      checked={!!aprovando.marcados[i.id]}
                      onChange={(e) => setAprovando((a) => ({ ...a, marcados: { ...a.marcados, [i.id]: e.target.checked } }))}
                    />
                    <span>{i.descricao} · {fmt(i.quantidade * i.valor_unitario)}</span>
                  </label>
                ))}
                <p><strong>Executado: {fmt(totalDe((o.orcamento_itens || []).filter((i) => aprovando.marcados[i.id])))}</strong></p>
                <div className="linha">
                  <button className="btn" onClick={() => confirmarAprovacao(o)}>Confirmar aprovação</button>
                  <button className="btn btn-sec" onClick={() => setAprovando(null)}>Cancelar</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
