import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase credentials missing. Please check your .env file.');
}

// Usamos placeholders para evitar erro de inicialização se as chaves estiverem vazias
const isUsingPlaceholders = !supabaseUrl || !supabaseAnonKey;
const url = supabaseUrl || 'https://placeholder-project.supabase.co';
const key = supabaseAnonKey || 'placeholder-key';

if (isUsingPlaceholders) {
  console.error('ERRO CRÍTICO: Configuração do Supabase ausente ou incompleta.');
}

export const supabase = createClient(
  url,
  key,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: window.localStorage
    }
  }
);
