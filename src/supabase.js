import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_KEY;

export const supabase = createClient(url, key);

// Formatação e helpers compartilhados
export const fmt = (v) =>
  (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const hojeISO = () => new Date().toLocaleDateString('en-CA');

export const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

export const erroLegivel = (err) => err?.message || 'Algo deu errado. Tente de novo.';

// Áreas que o dono pode liberar para cada funcionário
export const MODULOS = [
  { id: 'orcamentos', nome: 'Orçamentos' },
  { id: 'ordens', nome: 'Ordens de serviço' },
  { id: 'clientes', nome: 'Clientes' },
  { id: 'financeiro', nome: 'Financeiro (entradas, saídas, relatórios e cobrança)' },
  { id: 'minhas_os', nome: 'Mecânico: ver só as OS atribuídas a ele' },
];

// Dono tem todas as permissões; funcionário, só as que estão na lista dele
export const temPerm = (perfil, permissao) =>
  perfil?.papel === 'dono' || (perfil?.permissoes || []).includes(permissao);
