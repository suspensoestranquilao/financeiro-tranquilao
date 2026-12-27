import { useEffect, useState } from 'react';
import { supabase, temPerm } from './supabase.js';
import Login from './pages/Login.jsx';
import Clientes from './pages/Clientes.jsx';
import OrdensServico from './pages/OrdensServico.jsx';
import Orcamentos from './pages/Orcamentos.jsx';
import AvisosPush from './components/AvisosPush.jsx';
import Financeiro from './pages/Financeiro.jsx';
import Equipe from './pages/Equipe.jsx';

// Cada aba aparece só para quem tem a permissão indicada (o dono vê todas)
const ABAS = [
  { id: 'orcamentos', nome: 'Orçamentos', permite: ['orcamentos'], Componente: Orcamentos },
  { id: 'os', nome: 'Ordens de serviço', permite: ['ordens'], Componente: OrdensServico },
  { id: 'clientes', nome: 'Clientes', permite: ['clientes', 'orcamentos', 'ordens', 'financeiro'], Componente: Clientes },
  { id: 'financeiro', nome: 'Financeiro', permite: ['financeiro'], Componente: Financeiro },
  { id: 'equipe', nome: 'Equipe', permite: [], soDono: true, Componente: Equipe },
];

function abasDoPerfil(perfil) {
  return ABAS.filter((a) => {
    if (a.soDono) return perfil.papel === 'dono';
    return a.permite.some((p) => temPerm(perfil, p));
  });
}

export default function App() {
  const [sessao, setSessao] = useState(null);
  const [perfil, setPerfil] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [aba, setAba] = useState(null);

  async function carregarPerfil(userId) {
    const { data } = await supabase.from('perfis').select('*').eq('id', userId).maybeSingle();
    setPerfil(data);
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSessao(data.session);
      if (data.session) await carregarPerfil(data.session.user.id);
      setCarregando(false);
    });
    const { data: escuta } = supabase.auth.onAuthStateChange(async (_evento, novaSessao) => {
      setSessao(novaSessao);
      if (novaSessao) await carregarPerfil(novaSessao.user.id);
      else setPerfil(null);
    });
    return () => escuta.subscription.unsubscribe();
  }, []);

  if (carregando) return <div className="centro">Carregando...</div>;
  if (!sessao) return <Login />;

  const sair = <button className="btn btn-sec" onClick={() => supabase.auth.signOut()}>Sair</button>;

  // Conta criada, mas o dono ainda não liberou nenhuma área
  if (!perfil) {
    return (
      <div className="centro card">
        <p>Sua conta ainda não tem acesso ao financeiro. Peça ao dono para liberar seu acesso.</p>
        {sair}
      </div>
    );
  }

  const abas = abasDoPerfil(perfil);
  if (abas.length === 0) {
    return (
      <div className="centro card">
        <p>Olá, {perfil.nome || 'tudo bem'}. Sua conta foi criada, mas ainda não tem áreas liberadas. Peça ao dono para liberar o que você precisa.</p>
        {sair}
      </div>
    );
  }

  const abaAtiva = abas.find((a) => a.id === aba) || abas[0];
  const { Componente } = abaAtiva;

  return (
    <div className="app">
      <header className="topo">
        <img className="logo-topo" src="/logo.png" alt="Suspensões Tranquilão" />
        <div className="topo-direita">
          <span className="muted">{perfil.nome || sessao.user.email} · {perfil.papel === 'dono' ? 'dono' : 'funcionário'}</span>
          <AvisosPush perfilId={perfil.id} />
          {sair}
        </div>
      </header>
      <nav className="abas">
        {abas.map((a) => (
          <button key={a.id} className={abaAtiva.id === a.id ? 'aba on' : 'aba'} onClick={() => setAba(a.id)}>
            {a.nome}
          </button>
        ))}
      </nav>
      <main className="conteudo">
        <Componente perfil={perfil} aoAprovar={() => setAba('os')} />
      </main>
    </div>
  );
}
