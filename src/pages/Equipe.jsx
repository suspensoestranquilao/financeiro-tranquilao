import { useEffect, useState } from 'react';
import { supabase, MODULOS, erroLegivel } from '../supabase.js';

// Só o dono vê esta tela. A permissão real é aplicada pelo banco (RLS), esta tela só edita a lista.
export default function Equipe() {
  const [membros, setMembros] = useState([]);
  const [edicao, setEdicao] = useState({}); // { [id]: string[] } permissões em edição
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');

  async function carregar() {
    const { data, error } = await supabase.from('perfis').select('id, nome, papel, permissoes, created_at').order('created_at');
    if (error) return setErro(erroLegivel(error));
    setMembros(data);
    setEdicao(Object.fromEntries(data.map((m) => [m.id, m.permissoes || []])));
  }

  useEffect(() => { carregar(); }, []);

  function alternar(id, modulo) {
    setEdicao((e) => {
      const atual = e[id] || [];
      return { ...e, [id]: atual.includes(modulo) ? atual.filter((m) => m !== modulo) : [...atual, modulo] };
    });
  }

  async function salvar(m) {
    setErro(''); setMsg('');
    const { error } = await supabase.from('perfis').update({ permissoes: edicao[m.id] }).eq('id', m.id);
    if (error) return setErro(erroLegivel(error));
    setMsg(`Permissões de ${m.nome || 'membro'} salvas.`);
    carregar();
  }

  const funcionarios = membros.filter((m) => m.papel !== 'dono');

  return (
    <div>
      <div className="card">
        <h2>Equipe e permissões</h2>
        <p className="muted">
          Marque o que cada funcionário pode acessar. Quem não tiver nenhuma área marcada entra, mas vê só a tela de aguardando liberação.
          Para convidar alguém, a pessoa cria a conta pelo login do app; depois você libera as áreas aqui.
        </p>
        {erro && <p className="erro">{erro}</p>}
        {msg && <p className="ok">{msg}</p>}
      </div>

      {funcionarios.length === 0 && <div className="card"><p className="vazio">Nenhum funcionário cadastrado ainda.</p></div>}

      {funcionarios.map((m) => (
        <div key={m.id} className="card">
          <div className="linha">
            <div>
              <strong>{m.nome || 'Sem nome cadastrado'}</strong>
              <div className="muted">Funcionário</div>
            </div>
            <button className="btn" onClick={() => salvar(m)}>Salvar permissões</button>
          </div>
          <div className="permissoes">
            {MODULOS.map((mod) => (
              <label key={mod.id} className="check">
                <input
                  type="checkbox"
                  checked={(edicao[m.id] || []).includes(mod.id)}
                  onChange={() => alternar(m.id, mod.id)}
                />
                {mod.nome}
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
