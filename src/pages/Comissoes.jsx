import { useEffect, useState } from 'react';
import { supabase, erroLegivel, fmt, dataBR, hojeISO } from '../supabase.js';

const STATUS_OS = { orcado: 'Orçado', em_execucao: 'Em execução', concluido: 'Concluído' };
const COMISSAO_PADRAO = 0.10; // 10% sobre o valor executado da OS

// Comissão: valor digitado, ou 10% do executado quando não há valor digitado
function comissaoDe(o) {
  return o.comissao_valor != null ? Number(o.comissao_valor) : (Number(o.valor_total) - Number(o.desconto || 0)) * COMISSAO_PADRAO;
}

function recebidoDe(o) {
  return (o.recebimentos || []).reduce((s, r) => s + Number(r.valor), 0);
}

function primeiroDoMes() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA');
}

// Só o dono vê esta tela.
export default function Comissoes() {
  const [ordens, setOrdens] = useState([]);
  const [mecanicos, setMecanicos] = useState([]);
  const [filtro, setFiltro] = useState('todos');
  const [valores, setValores] = useState({}); // { [osId]: texto digitado }
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [novoNome, setNovoNome] = useState('');
  const [imprimindo, setImprimindo] = useState(false);
  const [de, setDe] = useState(primeiroDoMes());
  const [ate, setAte] = useState(hojeISO());
  const [mecRelatorio, setMecRelatorio] = useState('todos');
  const [formatoImp, setFormatoImp] = useState('80mm'); // '80mm' | 'A4'

  async function carregar() {
    const [o, p] = await Promise.all([
      supabase
        .from('ordens_servico')
        .select('id, numero, data, status, valor_total, desconto, comissao_valor, mecanico_id, clientes(nome), veiculos(placa, modelo), mecanicos!ordens_servico_mecanico_id_fkey(nome), recebimentos(valor)')
        .neq('status', 'cancelado')
        .order('data', { ascending: false }),
      supabase.from('mecanicos').select('id, nome, ativo').order('nome'),
    ]);
    const primeiroErro = o.error || p.error;
    if (primeiroErro) return setErro(erroLegivel(primeiroErro));
    setOrdens(o.data);
    setMecanicos(p.data);
    setValores(Object.fromEntries(o.data.map((x) => [x.id, comissaoDe(x).toFixed(2)])));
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

  // Salva a comissão digitada. Campo vazio volta para o padrão de 10%.
  async function salvar(os) {
    const texto = String(valores[os.id] ?? '').trim();
    const valor = texto === '' ? null : Number(texto.replace(',', '.'));
    if (valor !== null && (Number.isNaN(valor) || valor < 0)) return setErro('Valor de comissão inválido.');
    const padrao = (Number(os.valor_total) - Number(os.desconto || 0)) * COMISSAO_PADRAO;
    if (valor === null && os.comissao_valor == null) return;
    if (valor !== null && os.comissao_valor == null && Math.abs(valor - padrao) < 0.005) return;
    if (valor !== null && os.comissao_valor != null && Math.abs(valor - Number(os.comissao_valor)) < 0.005) return;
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

  // Agrupa as OS por mecânico (só quem tem OS)
  const grupos = mecanicos
    .map((m) => ({ m, lista: visiveis.filter((o) => o.mecanico_id === m.id) }))
    .filter((g) => g.lista.length > 0);

  const semMecanico = visiveis.filter((o) => !o.mecanico_id);

  // ---------- Relatório para impressão ----------
  if (imprimindo) {
    const periodo = ordens.filter((o) =>
      o.data >= de && o.data <= ate && o.mecanico_id && (mecRelatorio === 'todos' || o.mecanico_id === mecRelatorio)
    );
    const nomeMecRelatorio = mecRelatorio === 'todos' ? 'Todos' : mecanicos.find((m) => m.id === mecRelatorio)?.nome || '';
    const porMecanico = mecanicos
      .map((m) => ({ m, lista: periodo.filter((o) => o.mecanico_id === m.id) }))
      .filter((g) => g.lista.length > 0);
    const totalComissao = periodo.reduce((s, o) => s + comissaoDe(o), 0);

    const a4 = formatoImp === 'A4';
    return (
      <div>
        <style>{`@page { size: ${a4 ? 'A4' : '80mm 297mm'}; margin: 0; }`}</style>
        <div className="linha no-print">
          <label>Formato
            <select value={formatoImp} onChange={(e) => setFormatoImp(e.target.value)}>
              <option value="80mm">Bobina 80mm</option>
              <option value="A4">A4</option>
            </select>
          </label>
          <button className="btn" onClick={() => window.print()}>Imprimir</button>
          <button className="btn btn-sec" onClick={() => setImprimindo(false)}>Voltar</button>
        </div>
        <div className="print-area card" style={{ padding: a4 ? '12mm' : '4mm', fontSize: a4 ? '11pt' : '9pt' }}>
          <div className="cab-impressao">
            <div>
              <h2>Suspensões Tranquilão</h2>
              <div className="muted">Relatório dos mecânicos</div>
            </div>
            <div className="direita">
              <div>Período: {dataBR(de)} a {dataBR(ate)}</div>
              <div>Mecânico: {nomeMecRelatorio}</div>
              <div>Comissão total: {fmt(totalComissao)}</div>
            </div>
          </div>

          {porMecanico.length === 0 && <p>Nenhuma OS com mecânico no período.</p>}

          {porMecanico.map(({ m, lista }) => {
            const executado = lista.reduce((s, o) => s + Number(o.valor_total) - Number(o.desconto || 0), 0);
            const comissao = lista.reduce((s, o) => s + comissaoDe(o), 0);
            return (
              <div key={m.id}>
                <h2 className="sec">{m.nome} · {lista.length} OS</h2>
                <table className="tabela-impressao">
                  <thead>
                    <tr><th>Data</th><th>OS</th><th>Cliente</th><th>Veículo</th><th className="num">Executado</th><th className="num">Comissão</th></tr>
                  </thead>
                  <tbody>
                    {lista.map((o) => (
                      <tr key={o.id}>
                        <td>{dataBR(o.data)}</td>
                        <td>#{o.numero}</td>
                        <td>{o.clientes?.nome || ''}</td>
                        <td>{o.veiculos ? `${o.veiculos.placa || 's/ placa'} ${o.veiculos.modelo || ''}` : '—'}</td>
                        <td className="num">{fmt(Number(o.valor_total) - Number(o.desconto || 0))}</td>
                        <td className="num">{fmt(comissaoDe(o))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4}><strong>Total</strong></td>
                      <td className="num"><strong>{fmt(executado)}</strong></td>
                      <td className="num"><strong>{fmt(comissao)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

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
        <div className="linha">
          <h2>Comissão e carros feitos</h2>
          <div className="acoes">
            <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
              <option value="todos">Todos os mecânicos</option>
              {mecanicos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
              <option value="sem">Sem mecânico</option>
            </select>
          </div>
        </div>
        <p className="muted">A comissão padrão é 10% do valor executado. Digite outro valor para trocar, ou apague para voltar ao padrão. Salva ao sair do campo.</p>
        {erro && <p className="erro">{erro}</p>}
        {msg && <p className="muted">{msg}</p>}
        {grupos.length === 0 && semMecanico.length === 0 && <p className="muted">Nenhuma OS para este filtro.</p>}

        {grupos.map(({ m, lista }) => {
          const executado = lista.reduce((s, o) => s + Number(o.valor_total) - Number(o.desconto || 0), 0);
          const comissao = lista.reduce((s, o) => s + comissaoDe(o), 0);
          return (
            <div key={m.id} className="sec">
              <div className="linha item">
                <strong>{m.nome}</strong>
                <span className="muted">{lista.length} carros · executado {fmt(executado)}</span>
                <strong>Comissão: {fmt(comissao)}</strong>
              </div>
              {lista.map((o) => (
                <div key={o.id} className="item linha">
                  <div>
                    <strong>{o.veiculos ? `${o.veiculos.placa || 's/ placa'} · ${o.veiculos.modelo || ''}` : 'Sem veículo'}</strong>
                    <div className="muted">
                      {dataBR(o.data)} · OS #{o.numero} · {o.clientes?.nome || ''} · {STATUS_OS[o.status] || o.status} · executado {fmt(Number(o.valor_total) - Number(o.desconto || 0))}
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
          );
        })}

        {semMecanico.length > 0 && (filtro === 'todos' || filtro === 'sem') && (
          <div className="sec">
            <div className="linha item"><strong>Sem mecânico</strong><span className="muted">{semMecanico.length} OS</span></div>
            {semMecanico.map((o) => (
              <div key={o.id} className="item muted">
                {o.veiculos ? `${o.veiculos.placa || 's/ placa'} · ${o.veiculos.modelo || ''}` : 'Sem veículo'} · OS #{o.numero} · {o.clientes?.nome || ''}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Relatório dos mecânicos</h2>
        <div className="linha">
          <label>De <input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></label>
          <label>Até <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
          <label>Mecânico
            <select value={mecRelatorio} onChange={(e) => setMecRelatorio(e.target.value)}>
              <option value="todos">Todos</option>
              {mecanicos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </label>
          <button className="btn" onClick={() => setImprimindo(true)}>Imprimir relatório</button>
        </div>
        <p className="muted">Mostra, por mecânico, os carros feitos no período, o valor executado e a comissão.</p>
      </div>
    </div>
  );
}
