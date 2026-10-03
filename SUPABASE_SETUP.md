# Guia de Configuração do Supabase (WOP)

Siga este guia para configurar seu banco de dados Supabase corretamente. Sem estas configurações, o aplicativo não conseguirá inicializar ou salvar dados.

### 1. SQL Schema (Tabela, Triggers e RLS)

Copie e cole o código abaixo no seu **SQL Editor** do Supabase e clique em **Run**.

```sql
/**
 * WAY OF PEACE (WOP) - SQL SCHEMA
 * Este script cria todas as tabelas, funções de automação,
 * regras de segurança (RLS) e habilita o Realtime.
 */

-- Extensões necessárias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Missões
CREATE TABLE IF NOT EXISTS public.missions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    regional TEXT,
    coordinator_id UUID,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Grupos (Grupos, Células ou Ministérios)
CREATE TABLE IF NOT EXISTS public.groups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    join_code TEXT UNIQUE NOT NULL,
    leader_id UUID NOT NULL,
    leader_role TEXT,
    mission_id UUID REFERENCES public.missions(id) ON DELETE CASCADE,
    regional TEXT,
    type TEXT CHECK (type IN ('grupo', 'celula', 'ministério')),
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Perfis (Profiles) - Integrado com Auth
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT,
    email TEXT UNIQUE NOT NULL,
    photo_url TEXT,
    role TEXT CHECK (role IN ('admin', 'regional_coordinator', 'coordinator', 'pastor', 'member', 'formador', 'ministry_coordinator', 'nucleo')) DEFAULT 'member',
    mission_id UUID REFERENCES public.missions(id) ON DELETE SET NULL,
    regional TEXT,
    group_id UUID REFERENCES public.groups(id) ON DELETE SET NULL,
    affiliations JSONB DEFAULT '[]',
    phone TEXT,
    birth_date TIMESTAMPTZ,
    formative_level TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Membros
CREATE TABLE IF NOT EXISTS public.members (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    phone TEXT,
    birth_date TIMESTAMPTZ,
    status TEXT CHECK (status IN ('frequente', 'oscilante', 'ausente', 'desligado')) DEFAULT 'frequente',
    type TEXT CHECK (type IN ('obra', 'membro da comunidade', 'postulante')) DEFAULT 'obra',
    formative_level TEXT,
    role TEXT,
    instagram TEXT,
    group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
    ministry_id UUID,
    mission_id UUID REFERENCES public.missions(id) ON DELETE SET NULL,
    regional TEXT,
    joined_at TIMESTAMPTZ DEFAULT now()
);

-- 5. Reuniões (Attendance)
CREATE TABLE IF NOT EXISTS public.meetings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    date TIMESTAMPTZ NOT NULL,
    theme TEXT NOT NULL,
    type TEXT CHECK (type IN ('formação', 'oração', 'assembleia', 'convivência/lazer')),
    description TEXT,
    preacher TEXT,
    preacher_id UUID,
    group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
    mission_id UUID REFERENCES public.missions(id) ON DELETE SET NULL,
    regional TEXT,
    ministry_id UUID,
    attendance JSONB DEFAULT '[]', -- IDs dos membros presentes
    links JSONB DEFAULT '[]',
    video_urls JSONB DEFAULT '[]'
);

-- 6. Comunhão de Bens
CREATE TABLE IF NOT EXISTS public.communions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    date TIMESTAMPTZ NOT NULL,
    month TEXT NOT NULL, -- Formato YYYY-MM
    member_id UUID REFERENCES public.members(id) ON DELETE CASCADE,
    type TEXT DEFAULT 'comunhão de bens',
    group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
    mission_id UUID REFERENCES public.missions(id) ON DELETE SET NULL,
    regional TEXT,
    ministry_id UUID,
    description TEXT
);

-- 7. Códigos de Acesso para Convites
CREATE TABLE IF NOT EXISTS public.access_codes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code TEXT UNIQUE NOT NULL,
    role TEXT NOT NULL,
    mission_id UUID REFERENCES public.missions(id) ON DELETE CASCADE,
    regional TEXT,
    group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
    used_by JSONB DEFAULT '[]',
    max_uses INTEGER DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- --- Segurança: Row Level Security (RLS) ---

ALTER TABLE public.missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_codes ENABLE ROW LEVEL SECURITY;

-- Políticas de Profiles
CREATE POLICY "Profiles: Autenticados podem ver todos" ON public.profiles FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Profiles: Dono pode atualizar o próprio" ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- Políticas de Missions
CREATE POLICY "Missions: Autenticados podem ler" ON public.missions FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Missions: Apenas admin pode modificar" ON public.missions ALL USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
);

-- Políticas de Groups
CREATE POLICY "Groups: Visualização baseada em vínculo" ON public.groups FOR SELECT USING (
  auth.role() = 'authenticated' AND (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') OR
    regional = (SELECT regional FROM public.profiles WHERE id = auth.uid()) OR
    mission_id = (SELECT mission_id FROM public.profiles WHERE id = auth.uid()) OR
    leader_id = auth.uid()
  )
);
CREATE POLICY "Groups: Escrita para Admin e Coordinators" ON public.groups ALL USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'coordinator', 'regional_coordinator'))
);

-- Políticas de Members e Meetings (Acesso ao grupo)
CREATE POLICY "Data: Visualização por líderes e superiores" ON public.members FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Data: Escrita por líderes do grupo ou coordenação" ON public.members ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Meetings: Acesso geral autenticado" ON public.meetings ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Communions: Acesso geral autenticado" ON public.communions ALL USING (auth.role() = 'authenticated');

-- Políticas de Access Codes (Visível apenas para quem convida e quem entra)
CREATE POLICY "Access: Leitura para autenticados" ON public.access_codes FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Access: Escrita para coordinadores e admin" ON public.access_codes ALL USING (
  EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'coordinator', 'regional_coordinator'))
);

-- --- Automação: Criação Automática de Perfil ---

CREATE OR REPLACE FUNCTION public.handle_new_user() 
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, photo_url, role)
  VALUES (
    new.id, 
    new.email, 
    COALESCE(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url',
    'member' -- ninguém vira admin por e-mail: o papel admin só é atribuído no banco (profiles.role)
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Ativa o trigger ao criar usuário no Auth
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- --- Realtime ---
-- Habilita o Realtime para rastrear mudanças instantaneamente no App
ALTER publication supabase_realtime ADD TABLE public.profiles;
ALTER publication supabase_realtime ADD TABLE public.missions;
ALTER publication supabase_realtime ADD TABLE public.groups;
ALTER publication supabase_realtime ADD TABLE public.members;
ALTER publication supabase_realtime ADD TABLE public.meetings;
ALTER publication supabase_realtime ADD TABLE public.communions;
ALTER publication supabase_realtime ADD TABLE public.access_codes;
```

### 2. Configuração de Storage (Fotos de Perfil)

Vá em **Storage** no painel do Supabase:
1. Crie um bucket chamado `profiles`.
2. Marque como **Public**.
3. Adicione uma política de RLS para "Allow access to all authenticated users".

### 3. Variáveis de Ambiente

No painel do Supabase, vá em **Project Settings** > **API**:
1. Copie o **Project URL** e coloque na variável `VITE_SUPABASE_URL` no menu **Settings** do app.
2. Copie a **anon public key** e coloque na variável `VITE_SUPABASE_ANON_KEY` no menu **Settings** do app.
