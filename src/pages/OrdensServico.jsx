import { useEffect, useState } from 'react';
import { supabase, fmt, hojeISO, dataBR, erroLegivel, temPerm } from '../supabase.js';

const STATUS = {
  orcado: 'Orçado',
  em_execucao: 'Em execução',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

const FORMAS = ['Pix', 'Dinheiro', 'Cartão', 'Transferência', 'Outro'];

const vazio = { cliente_id: '', veiculo_id: '', descricao: '', valor_total: '', data: hojeISO() };

export default function OrdensServico({ perfil, osAlvo }) {
  const [clientes, setClientes] = useState([]);
  const [veiculos, setVeiculos] = useState([]);
  const [ordens, setOrdens] = useState([]);
  const [form, setForm] = useState(vazio);
  const [filtroStatus, setFiltroStatus] = useState('ativas');
  const [filtroDia, setFiltroDia] = useState(''); // dia de conclusão (ordens já feitas)
  const [pagando, setPagando] = useState(null); // { id, forma, data }
  const [erro, setErro] = useState('');
  const [impressao, setImpressao] = useState(null); // ordem em visualização de impressão
  const [editando, setEditando] = useState(null); // { id, mecanico_id, veiculo_id, data, descricao, observacoes }
  const [mecanicos, setMecanicos] = useState([]);
  const [servicos, setServicos] = useState(null); // { os, marcados: { [itemId]: bool } }

  async function carregar() {
    const [c, v, o] = await Promise.all([
      supabase.from('clientes').select('id, nome').order('nome'),
      supabase.from('veiculos').select('id, cliente_id, placa, modelo'),
      supabase
        .from('ordens_servico')
        .select('*, clientes(nome, faturado), veiculos(placa, modelo), orcamentos(numero), recebimentos(valor), mecanicos!ordens_servico_mecanico_id_fkey(nome), os_itens(id, descricao, valor, executado, ordem)')
        .order('created_at', { ascending: false }),
    ]);
    const primeiroErro = c.error || v.error || o.error;
    if (primeiroErro) return setErro(erroLegivel(primeiroErro));
    setClientes(c.data);
    setVeiculos(v.data);
    setOrdens(o.data);
    const { data: pf } = await supabase.from('mecanicos').select('id, nome').eq('ativo', true).order('nome');
    setMecanicos(pf || []);
  }

  useEffect(() => { carregar(); }, []);

  function abrirEdicao(o) {
    setErro('');
    setEditando({
      id: o.id,
      cliente_id: o.cliente_id,
      mecanico_id: o.mecanico_id || '',
      veiculo_id: o.veiculo_id || '',
      data: o.data,
      descricao: o.descricao,
      observacoes: o.observacoes || '',
      desconto: o.desconto || 0,
    });
  }

  function abrirServicos(o) {
    setErro('');
    setServicos({ os: o, marcados: Object.fromEntries((o.os_itens || []).map((i) => [i.id, i.executado])) });
  }

  async function salvarServicos() {
    const ids = Object.entries(servicos.marcados).filter(([, v]) => v).map(([k]) => k);
    if (ids.length === 0) return setErro('Mantenha pelo menos um serviço executado.');
    setErro('');
    const { error } = await supabase.rpc('atualizar_servicos_os', { p_os_id: servicos.os.id, p_executados: ids });
    if (error) return setErro(erroLegivel(error));
    setServicos(null);
    carregar();
  }

  async function salvarEdicao() {
    if (!editando.descricao.trim()) return setErro('A descrição não pode ficar vazia.');
    setErro('');
    const { error } = await supabase
      .from('ordens_servico')
      .update({
        mecanico_id: editando.mecanico_id || null,
        veiculo_id: editando.veiculo_id || null,
        data: editando.data,
        descricao: editando.descricao.trim(),
        observacoes: editando.observacoes.trim() || null,
      })
      .eq('id', editando.id);
    if (error) return setErro(erroLegivel(error));
    const { error: erroDesc } = await supabase.rpc('ajustar_desconto_os', {
      p_os_id: editando.id,
      p_desconto: Number(editando.desconto || 0),
    });
    if (erroDesc) return setErro(erroLegivel(erroDesc));
    setEditando(null);
    carregar();
  }

  // Ao abrir pelo aviso: mostra todas as ordens e rola até a ordem certa
  useEffect(() => {
    if (!osAlvo) return;
    setFiltroStatus('todas');
    const t = setTimeout(() => {
      document.getElementById(`os-${osAlvo}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 300);
    return () => clearTimeout(t);
  }, [osAlvo, ordens.length]);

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

  async function confirmarPagamento(o) {
    setErro('');
    const { error } = await supabase.rpc('pagar_ordem_com_desconto', {
      p_id: o.id,
      p_forma: pagando.forma,
      p_data: pagando.data,
      p_desconto: Number(pagando.desconto || 0),
    });
    if (error) return setErro(erroLegivel(error));
    setPagando(null);
    carregar();
  }

  const veiculosDoCliente = veiculos.filter((v) => v.cliente_id === form.cliente_id);

  const listaFiltrada = ordens.filter((o) => {
    if (filtroDia) return o.status === 'concluido' && (o.concluido_em || o.data) === filtroDia;
    if (filtroStatus === 'todas') return true;
    if (filtroStatus === 'ativas') return o.status === 'orcado' || o.status === 'em_execucao';
    if (filtroStatus === 'pagas') {
      const pago = (o.recebimentos || []).reduce((s, r) => s + Number(r.valor), 0);
      return o.status !== 'cancelado' && Number(o.valor_total) - Number(o.desconto || 0) - pago <= 0;
    }
    return o.status === filtroStatus;
  });

  // ---------- Visualização de impressão ----------
  if (impressao) {
    const o = impressao;
    const pago = (o.recebimentos || []).reduce((s, r) => s + Number(r.valor), 0);
    const saldo = Number(o.valor_total) - Number(o.desconto || 0) - pago;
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
              <div className="muted">Ordem de serviço nº {o.numero}</div>
            </div>
            <div className="direita">
              <div>Data: {dataBR(o.data)}</div>
              {o.orcamentos && <div>Orçamento nº {o.orcamentos.numero}</div>}
            </div>
          </div>
          <div className="bloco-cliente">
            <strong>Cliente:</strong> {o.clientes?.nome}
            {o.veiculos && <div><strong>Veículo:</strong> {o.veiculos.placa || 's/ placa'} {o.veiculos.modelo || ''}</div>}
          </div>
          <h2 className="sec">Serviços executados</h2>
          <ul>
            {o.descricao.split('; ').map((d, idx) => <li key={idx}>{d}</li>)}
          </ul>
          {o.observacoes && (
            <p className="pendente-impressao"><strong>Pendente:</strong> {o.observacoes.replace('PENDENTE (não executado): ', '')}</p>
          )}
          <table className="tabela-impressao">
            <tbody>
              <tr><td>Valor total</td><td className="num">{fmt(o.valor_total)}</td></tr>
              {Number(o.desconto) > 0 && <tr><td>Desconto</td><td className="num">{fmt(o.desconto)}</td></tr>}
              <tr><td>Já pago</td><td className="num">{fmt(pago)}</td></tr>
              <tr><td><strong>Saldo</strong></td><td className="num"><strong>{fmt(Math.max(0, saldo))}</strong></td></tr>
            </tbody>
          </table>
          <p className="muted">Status: {STATUS[o.status]}</p>
        </div>
      </div>
    );
  }

  // Mecânico (só "minhas_os") apenas consulta as OS dele
  const podeEditar = temPerm(perfil, 'ordens');

  return (
    <div>
      {podeEditar && <form className="card" onSubmit={criarOS}>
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
      </form>}

      {erro && <p className="erro">{erro}</p>}

      <div className="card">
        <div className="linha">
          <h2>Ordens ({listaFiltrada.length})</h2>
          <div className="acoes">
            <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} disabled={!!filtroDia}>
              <option value="ativas">Em aberto</option>
            <option value="todas">Todas</option>
            <option value="pagas">Pagas</option>
              {Object.entries(STATUS).map(([k, nome]) => <option key={k} value={k}>{nome}</option>)}
            </select>
            <label>Feitas no dia
              <input type="date" value={filtroDia} onChange={(e) => setFiltroDia(e.target.value)} />
            </label>
            {filtroDia && <button className="btn btn-sec" onClick={() => setFiltroDia('')}>Limpar dia</button>}
          </div>
        </div>
        {listaFiltrada.length === 0 && <p className="vazio">Nenhuma ordem nesse filtro.</p>}
        {listaFiltrada.map((o) => {
          const pago = (o.recebimentos || []).reduce((s, r) => s + Number(r.valor), 0);
          const saldo = Number(o.valor_total) - Number(o.desconto || 0) - pago;
          const faturado = !!o.clientes?.faturado;
          const podePagar = saldo > 0 && o.status !== 'cancelado' && !faturado;
          return (
            <div key={o.id} id={`os-${o.id}`} className={`item${osAlvo === o.id ? ' destaque' : ''}`}>
              <div className="linha">
                <div>
                  <strong>#{o.numero} · {o.clientes?.nome}</strong>
                  {o.orcamentos && <span className="tag">Do orçamento #{o.orcamentos.numero}</span>}
                  <div>{o.descricao}</div>
                  <div className="muted">Mecânico: {o.mecanicos?.nome || 'não atribuído'}</div>
                  {o.observacoes && <div className="pendente">{o.observacoes}</div>}
                  <div className="muted">
                    {o.veiculos ? `${o.veiculos.placa || 's/ placa'} ${o.veiculos.modelo || ''} · ` : ''}
                    {dataBR(o.data)} · {fmt(o.valor_total)}
                    {Number(o.desconto) > 0 && <> · desconto {fmt(o.desconto)}</>}
                  </div>
                  <div>
                    {saldo <= 0
                      ? <span className="tag ok">Paga</span>
                      : <span className="tag warn">Pago {fmt(pago)} · saldo {fmt(saldo)}</span>}
                  </div>
                </div>
                <div className="acoes">
                  {podeEditar && <button className="btn btn-sec" onClick={() => abrirEdicao(o)}>Editar</button>}
                  {podeEditar && o.status !== 'cancelado' && <button className="btn btn-sec" onClick={() => abrirServicos(o)}>Serviços</button>}
                  <button className="btn btn-sec" onClick={() => setImpressao(o)}>Imprimir</button>
                  {podeEditar && (
                    <select value={o.status} onChange={(e) => mudarStatus(o, e.target.value)}>
                      {Object.entries(STATUS).map(([k, nome]) => <option key={k} value={k}>{nome}</option>)}
                    </select>
                  )}
                  {faturado && o.fatura_id && <span className="tag">Faturada</span>}
                  {faturado && !o.fatura_id && o.status !== 'cancelado' && <span className="tag">Cliente faturado · receber na fatura</span>}
                  {podeEditar && podePagar && (
                    <button className="btn" onClick={() => { setErro(''); setPagando({ id: o.id, forma: 'Pix', data: hojeISO(), desconto: '' }); }}>
                      Confirmar pagamento
                    </button>
                  )}
                  {podeEditar && perfil.papel === 'dono' && !o.orcamento_id && (
                    <button className="btn btn-sec" onClick={() => excluirOS(o)}>Excluir</button>
                  )}
                </div>
              </div>

              {editando?.id === o.id && (
                <div className="aprovacao">
                  <h2>Editar OS #{o.numero}</h2>
                  <div className="grid">
                    <label>Mecânico
                      <select value={editando.mecanico_id} onChange={(e) => setEditando({ ...editando, mecanico_id: e.target.value })}>
                        <option value="">Sem mecânico</option>
                        {mecanicos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                      </select>
                    </label>
                    <label>Veículo
                      <select value={editando.veiculo_id} onChange={(e) => setEditando({ ...editando, veiculo_id: e.target.value })}>
                        <option value="">Sem veículo</option>
                        {veiculos.filter((v) => v.cliente_id === editando.cliente_id).map((v) => (
                          <option key={v.id} value={v.id}>{v.placa || 's/ placa'} {v.modelo ? `· ${v.modelo}` : ''}</option>
                        ))}
                      </select>
                    </label>
                    <label>Data <input type="date" value={editando.data} onChange={(e) => setEditando({ ...editando, data: e.target.value })} /></label>
                  </div>
                  <label>Descrição (serviços executados)
                    <textarea rows={3} value={editando.descricao} onChange={(e) => setEditando({ ...editando, descricao: e.target.value })} />
                  </label>
                  <label>Observações
                    <input value={editando.observacoes} onChange={(e) => setEditando({ ...editando, observacoes: e.target.value })} />
                  </label>
                  <label>Desconto (R$)
                    <input type="number" step="0.01" min="0" value={editando.desconto} onChange={(e) => setEditando({ ...editando, desconto: e.target.value })} />
                  </label>
                  <p className="muted">O desconto só abate do valor da OS.</p>
                  <p className="muted">O valor total e os pagamentos não são alterados aqui.</p>
                  {erro && <p className="erro">{erro}</p>}
                  <div className="linha">
                    <button className="btn" onClick={salvarEdicao}>Salvar</button>
                    <button className="btn btn-sec" onClick={() => setEditando(null)}>Cancelar</button>
                  </div>
                </div>
              )}

              {servicos?.os.id === o.id && (
                <div className="aprovacao">
                  <h2>Serviços da OS #{o.numero}</h2>
                  <p className="muted">
                    Desmarque o que o cliente desistiu: vai para a observação como pendente. Só dá para tirar serviços que ainda não foram pagos.
                  </p>
                  {[...(o.os_itens || [])].sort((a, b) => a.ordem - b.ordem).map((i) => (
                    <label key={i.id} className="check-item">
                      <input
                        type="checkbox"
                        checked={!!servicos.marcados[i.id]}
                        onChange={(e) => setServicos((s) => ({ ...s, marcados: { ...s.marcados, [i.id]: e.target.checked } }))}
                      />
                      <span>{i.descricao} · {fmt(i.valor)}</span>
                    </label>
                  ))}
                  <p><strong>Total executado: {fmt((o.os_itens || []).filter((i) => servicos.marcados[i.id]).reduce((s, i) => s + Number(i.valor), 0))}</strong></p>
                  {erro && <p className="erro">{erro}</p>}
                  <div className="linha">
                    <button className="btn" onClick={salvarServicos}>Salvar serviços</button>
                    <button className="btn btn-sec" onClick={() => setServicos(null)}>Cancelar</button>
                  </div>
                </div>
              )}

              {pagando?.id === o.id && (
                <div className="linha pequeno">
                  <select value={pagando.forma} onChange={(e) => setPagando({ ...pagando, forma: e.target.value })}>
                    {FORMAS.map((f) => <option key={f}>{f}</option>)}
                  </select>
                  <input type="date" value={pagando.data} onChange={(e) => setPagando({ ...pagando, data: e.target.value })} />
                  <label>Desconto (R$)
                    <input type="number" step="0.01" min="0" value={pagando.desconto} onChange={(e) => setPagando({ ...pagando, desconto: e.target.value })} />
                  </label>
                  <button className="btn" onClick={() => confirmarPagamento(o)}>
                    Confirmar pagamento de {fmt(saldo - Number(pagando.desconto || 0))}
                  </button>
                  <button className="btn btn-sec" onClick={() => setPagando(null)}>Cancelar</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
