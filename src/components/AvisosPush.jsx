import { useState } from 'react';
import { ativarAvisos, avisosSuportados } from '../push.js';

export default function AvisosPush({ perfilId }) {
  const [msg, setMsg] = useState('');
  if (!avisosSuportados()) return null;

  async function ativar() {
    setMsg('');
    try {
      await ativarAvisos(perfilId);
      setMsg('Avisos ativados neste aparelho.');
    } catch (err) {
      setMsg(err.message || 'Não foi possível ativar.');
    }
  }

  return (
    <>
      <button className="btn btn-sec" onClick={ativar}>Ativar avisos</button>
      {msg && <span className="muted">{msg}</span>}
    </>
  );
}
