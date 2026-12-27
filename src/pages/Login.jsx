import { useState } from 'react';
import { supabase, erroLegivel } from '../supabase.js';

export default function Login() {
  const [modo, setModo] = useState('entrar'); // 'entrar' | 'criar'
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e) {
    e.preventDefault();
    setErro('');
    setAviso('');
    setEnviando(true);
    try {
      if (modo === 'entrar') {
        // Funcionário pode entrar só com o nome de usuário (ex.: "diego"); o app completa o domínio
        const usuario = email.trim().toLowerCase();
        const emailLogin = usuario.includes('@') ? usuario : `${usuario}@tranquilao.local`;
        const { error } = await supabase.auth.signInWithPassword({ email: emailLogin, password: senha });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password: senha,
          options: { data: { nome } },
        });
        if (error) throw error;
        if (!data.session) {
          setAviso('Cadastro feito. Confirme o e-mail antes de entrar, se o sistema pedir.');
        }
      }
    } catch (err) {
      setErro(erroLegivel(err));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="centro">
      <form className="card login" onSubmit={enviar}>
        <img className="logo-login" src="/logo.png" alt="Suspensões Tranquilão" />
        <h1>Financeiro Tranquilão</h1>
        <div className="abas-login">
          <button type="button" className={modo === 'entrar' ? 'aba on' : 'aba'} onClick={() => setModo('entrar')}>Entrar</button>
          <button type="button" className={modo === 'criar' ? 'aba on' : 'aba'} onClick={() => setModo('criar')}>Criar conta</button>
        </div>
        {modo === 'criar' && (
          <label>Nome
            <input value={nome} onChange={(e) => setNome(e.target.value)} required />
          </label>
        )}
        <label>{modo === 'entrar' ? 'E-mail ou usuário' : 'E-mail'}
          <input
            type={modo === 'entrar' ? 'text' : 'email'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
            placeholder={modo === 'entrar' ? 'ex.: diego ou contato@...' : 'seu@email.com'}
          />
        </label>
        <label>Senha
          <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required minLength={6} autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} />
        </label>
        {erro && <p className="erro">{erro}</p>}
        {aviso && <p className="aviso">{aviso}</p>}
        <button className="btn" type="submit" disabled={enviando}>
          {enviando ? 'Aguarde...' : modo === 'entrar' ? 'Entrar' : 'Criar conta'}
        </button>
      </form>
    </div>
  );
}
