import { useEffect, useMemo, useState } from 'react';
import { supabase, fmt, erroLegivel } from '../supabase.js';

// Busca na tabela de preços de amortecedores e devolve o item escolhido ao editor do orçamento
export default function SeletorAmortecedor({ onEscolher }) {
  const [tabela, setTabela] = useState([]);
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    supabase
      .from('tabela_amortecedores')
      .select('numero, veiculo, preco, descricao, observacao')
      .eq('disponivel', true)
      .not('preco', 'is', null)
      .order('veiculo')
      .then(({ data, error }) => {
        if (error) return setErro(erroLegivel(error));
        setTabela(data);
      });
  }, []);

  const resultados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return [];
    return tabela.filter((t) => t.veiculo.toLowerCase().includes(termo)).slice(0, 8);
  }, [busca, tabela]);

  function escolher(t) {
    onEscolher({
      descricao: `Amortecedores ${t.veiculo}${t.descricao ? ` (${t.descricao})` : ''}`,
      valor: Number(t.preco),
    });
    setBusca('');
  }

  return (
    <div className="seletor-amortecedor">
      <label className="largo">Buscar carro na tabela de amortecedores
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Ex.: gol, onix, hilux" />
      </label>
      {erro && <p className="erro">{erro}</p>}
      {busca.trim() && resultados.length === 0 && <p className="muted">Nenhum modelo disponível com esse nome.</p>}
      {resultados.length > 0 && (
        <div className="resultados-amortecedor">
          {resultados.map((t) => (
            <button key={t.numero} type="button" className="btn btn-sec" onClick={() => escolher(t)}>
              {t.veiculo} · {fmt(t.preco)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
