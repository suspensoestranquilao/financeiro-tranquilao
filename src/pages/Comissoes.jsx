import { useEffect, useState } from 'react';
import { supabase, erroLegivel, fmt, dataBR } from '../supabase.js';

const STATUS_OS = { orcado: 'Orçado', em_execucao: 'Em execução', concluido: 'Concluído' };

// Só o dono vê esta tela. A comissão é digitada manualmente em cada OS.
export default function Comissoes() {
  const [ordens, setOrdens] = useState([]);
  const [mecanicos, setMecanicos] = useState([]);
  const [filtro, setFiltro] = useState('todos');
  const [valores, setValores] = useState({}); // { [osId]: texto digitado }
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [novoNome, setNovoNome] = useState('');

  async function carregar() {
    const [o, p] = await Promise.all([
      supabase
        .from('ordens_servico')
        .select('id, numero, data, status, valor_total, comissao_valor, mecanico_id, clientes(nome), mecanicos!ordens_servico_mecanico_id_fkey(nome)')
        .neq('status', 'cancelado')
        .order('data', { ascending: false }),
      supabase.from('mecanicos').select('id, nome, ativo').order('nome'),
    ]);
    const primeiroErro = o.error || p.error;
    if (primeiroErro) return setErro(erroLegivel(primeiroErro));
    setOrdens(o.data);
    setMecanicos(p.data);
    setValores(Object.fromEntries(o.data.map((x) => [x.id, x.comissao_valor ?? ''])));
  }

  useEffect(() => { carregar(); }, []);

  async function cadastrarMecanico() {
    const nome = novoNome.trim();
    if (!nome) return setErro('Digite o nome do mecânico.');
    setErro('');
    const { error } = await supabase.from('mecanicos').insert({ nome });
    if (error) return setErro(erroLegivel(error));
    setNovoNome('');
    setMsg(`Mecânico ${nome} cadastrado.`);
    carregar();
  }

  async function alternarAtivo(m) {
    setErro('');
    const { error } = await supabase.from('mecanicos').update({ ativo: !m.ativo }).eq('id', m.id);
    if (error) return setErro(erroLegivel(error));
    carregar();
  }

  async function salvar(os) {
    const texto = String(valores[os.id] ?? '').trim();
    const valor = texto === '' ? null : Number(texto.replace(',', '.'));
    if (valor !== null && (Number.isNaN(valor) || valor < 0)) return setErro('Valor de comissão inválido.');
    if (valor === (os.comissao_valor ?? null)) return;
    setErro('');
    setMsg('');
    const { error } = await supabase.from('ordens_servico').update({ comissao_valor: valor }).eq('id', os.id);
    if (error) return setErro(erroLegivel(error));
    setMsg(`Comissão da OS #${os.numero} salva.`);
    carregar();
  }

  const visiveis = ordens.filter((o) =>
    filtro === 'todos' ? true : filtro === 'sem' ? !o.mecanico_id : o.mecanico_id === filtro
  );

  const resumo = mecanicos
    .map((m) => {
      const lista = ordens.filter((o) => o.mecanico_id === m.id);
      return {
        m,
        qtd: lista.length,
        executado: lista.reduce((s, o) => s + Number(o.valor_total), 0),
        comissao: lista.reduce((s, o) => s + Number(o.comissao_valor || 0), 0),
      };
    })
    .filter((r) => r.qtd > 0);

  return (
    <div>
      <div className="card">
        <h2>Mecânicos</h2>
        <p className="muted">Mecânicos não precisam de acesso ao sistema. Cadastre só o nome para calcular a comissão.</p>
        <div className="linha">
          <input value={novoNome} placeholder="Nome do mecânico" onChange={(e) => setNovoNome(e.target.value)} />
          <button className="btn" onClick={cadastrarMecanico}>Cadastrar</button>
        </div>
        {mecanicos.map((m) => (
          <div key={m.id} className="linha item">
            <span>{m.nome} {!m.ativo && <span className="muted">(desativado)</span>}</span>
            <button className="btn btn-sec" onClick={() => alternarAtivo(m)}>{m.ativo ? 'Desativar' : 'Reativar'}</button>
          </div>
        ))}
        {mecanicos.length === 0 && <p className="muted">Nenhum mecânico cadastrado.</p>}
      </div>

      <div className="card">
        <h2>Comissão dos mecânicos</h2>
        <p className="muted">Digite a comissão de cada OS e saia do campo para salvar.</p>
        {erro && <p className="erro">{erro}</p>}
        {msg && <p className="muted">{msg}</p>}
        {resumo.length === 0 && <p className="muted">Nenhuma OS com mecânico atribuído ainda.</p>}
        {resumo.map((r) => (
          <div key={r.m.id} className="linha item">
            <strong>{r.m.nome}</strong>
            <span className="muted">{r.qtd} OS · executado {fmt(r.executado)}</span>
            <strong>Comissão: {fmt(r.comissao)}</strong>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="linha">
          <h2>Ordens de serviço</h2>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="todos">Todos os mecânicos</option>
            {mecanicos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            <option value="sem">Sem mecânico</option>
          </select>
        </div>
        {visiveis.length === 0 && <p className="muted">Nenhuma OS para este filtro.</p>}
        {visiveis.map((o) => (
          <div key={o.id} className="item linha">
            <div>
              <strong>{dataBR(o.data)} · OS #{o.numero}</strong> {o.clientes?.nome || ''}
              <div className="muted">
                {STATUS_OS[o.status] || o.status} · mecânico: {o.mecanicos?.nome || 'não atribuído'} · valor {fmt(o.valor_total)}
              </div>
            </div>
            <label>Comissão (R$)
              <input
                type="text"
                inputMode="decimal"
                value={valores[o.id] ?? ''}
                onChange={(e) => setValores({ ...valores, [o.id]: e.target.value })}
                onBlur={() => salvar(o)}
              />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}
