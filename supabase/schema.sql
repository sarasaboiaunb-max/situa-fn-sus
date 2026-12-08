-- SITUA FN-SUS — estrutura do banco (Supabase / PostgreSQL)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run".
-- Depois rode seed.sql (carga inicial com fontes).

-- ========== PERFIS E ACESSO ==========
create table if not exists perfis (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  nome text,
  papel text not null default 'leitura' check (papel in ('admin','equipe','leitura')),
  criado_em timestamptz not null default now()
);

-- O primeiro usuário criado vira admin; os seguintes entram como "leitura".
create or replace function criar_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into perfis(user_id, email, papel)
  values (new.id, new.email, case when exists(select 1 from perfis) then 'leitura' else 'admin' end)
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users for each row execute function criar_perfil();

create or replace function papel_atual() returns text
language sql stable security definer set search_path = public as $$
  select papel from perfis where user_id = auth.uid()
$$;
create or replace function e_membro() returns boolean language sql stable as $$ select papel_atual() is not null $$;
create or replace function pode_editar() returns boolean language sql stable as $$ select papel_atual() in ('admin','equipe') $$;
create or replace function e_admin() returns boolean language sql stable as $$ select papel_atual() = 'admin' $$;

-- ========== FONTES E COLETA ==========
create table if not exists fontes (
  id text primary key,
  nome text not null,
  tipo text not null default 'rss',
  url text not null,
  categoria text not null check (categoria in ('alertas','noticias','normativas')),
  oficial boolean not null default false,
  ativa boolean not null default true,
  etag text, last_modified text,
  ultima_coleta timestamptz, ultimo_sucesso timestamptz,
  status text not null default 'nunca' check (status in ('ok','sem_novidade','erro','nunca')),
  ultimo_erro text, itens_ultima int
);

create table if not exists coletas_log (
  id bigint generated always as identity primary key,
  inicio timestamptz not null default now(), fim timestamptz,
  modo text not null, origem text not null default 'agendada',
  novos int default 0, atualizados int default 0, ignorados int default 0,
  erros jsonb default '[]'::jsonb
);

create table if not exists pedidos_coleta (
  id bigint generated always as identity primary key,
  solicitado_por uuid default auth.uid(),
  solicitado_em timestamptz not null default now(),
  status text not null default 'enviado'
);

-- ========== OCORRÊNCIAS ==========
create table if not exists ocorrencias (
  id bigint generated always as identity primary key,
  titulo text not null,
  tipo_emergencia text not null,
  ufs text[] not null default '{}',
  municipios text[] not null default '{}',
  criticidade text not null default 'amarelo' check (criticidade in ('verde','amarelo','laranja','vermelho')),
  criticidade_origem text not null default 'automatica' check (criticidade_origem in ('automatica','manual')),
  situacao text not null default 'monitoramento' check (situacao in
    ('identificada','monitoramento','potencial_apoio_federal','acionamento_avaliacao','acionamento_confirmado','operacao_andamento','encerrada')),
  situacao_origem text not null default 'automatica' check (situacao_origem in ('automatica','manual')),
  numeros jsonb not null default '{}'::jsonb,
  resumo text,
  observacoes text,
  inicio timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  qtd_noticias int not null default 0,
  menciona_fnsus boolean not null default false,
  menciona_agsus boolean not null default false
);
create index if not exists ocorrencias_atualizado on ocorrencias(atualizado_em desc);

create table if not exists ocorrencia_eventos (
  id bigint generated always as identity primary key,
  ocorrencia_id bigint not null references ocorrencias(id) on delete cascade,
  quando timestamptz not null default now(),
  tipo text not null check (tipo in ('criada','noticia','numeros','situacao','criticidade','nota')),
  texto text not null,
  url text,
  autor text default 'coletor'
);
create index if not exists eventos_ocorrencia on ocorrencia_eventos(ocorrencia_id, quando desc);

create table if not exists favoritos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ocorrencia_id bigint not null references ocorrencias(id) on delete cascade,
  nota text,
  criado_em timestamptz not null default now(),
  primary key (user_id, ocorrencia_id)
);

-- ========== NOTÍCIAS ==========
create table if not exists noticias (
  id bigint generated always as identity primary key,
  url text not null,
  url_hash text not null unique,
  titulo text not null,
  titulo_hash text not null,
  veiculo text,
  fonte_id text references fontes(id),
  publicado_em timestamptz,
  coletado_em timestamptz not null default now(),
  resumo text,
  categoria text not null default 'noticias',
  temas text[] not null default '{}',
  instituicoes text[] not null default '{}',
  tipos_emergencia text[] not null default '{}',
  ufs text[] not null default '{}',
  numeros jsonb not null default '{}'::jsonb,
  relevancia int not null default 0,
  oficial boolean not null default false,
  ocorrencia_id bigint references ocorrencias(id) on delete set null
);
create index if not exists noticias_titulo_hash on noticias(titulo_hash);
create index if not exists noticias_publicado on noticias(publicado_em desc);

-- ========== AVISOS METEOROLÓGICOS (INMET) ==========
create table if not exists avisos_meteo (
  id text primary key,
  evento text not null,
  severidade text not null check (severidade in ('amarelo','laranja','vermelho')),
  inicio timestamptz, fim timestamptz,
  ufs text[] not null default '{}',
  area text,
  descricao text,
  link text,
  publicado_em timestamptz,
  coletado_em timestamptz not null default now()
);
create index if not exists avisos_fim on avisos_meteo(fim desc);

-- ========== BASES, OPERAÇÕES, INDICADORES ==========
create table if not exists bases (
  id text primary key,
  nome text not null, cidade text, uf text not null,
  tipo text not null default 'base',
  situacao text not null default 'nao_informada' check (situacao in ('funcionamento','implantacao','prevista','nao_informada')),
  data_inauguracao text, abrangencia text, local text, observacoes text,
  fontes jsonb not null default '[]'::jsonb,
  atualizado_em timestamptz not null default now()
);

create table if not exists operacoes (
  id text primary key,
  nome text not null, uf text, municipios text[] not null default '{}',
  tipo_emergencia text,
  situacao text not null default 'nao_informada' check (situacao in ('avaliacao','mobilizacao_confirmada','andamento','concluida','suspensa','nao_informada')),
  inicio text, fim text, contexto text,
  profissionais int, atendimentos int, participacao_agsus text,
  fontes jsonb not null default '[]'::jsonb,
  ocorrencia_id bigint references ocorrencias(id) on delete set null,
  atualizado_em timestamptz not null default now()
);

create table if not exists indicadores (
  id text primary key,
  nome text not null, valor numeric, prefixo text, unidade text, referencia text,
  fonte_titulo text, fonte_url text, data_fonte text, divergencia text,
  atualizado_em timestamptz not null default now()
);

create table if not exists indicadores_historico (
  id bigint generated always as identity primary key,
  indicador_id text not null, valor numeric, registrado_em timestamptz not null default now(), fonte_url text
);

-- ========== BRIEFINGS E CONFIGURAÇÕES ==========
create table if not exists briefings (
  data date primary key,
  gerado_em timestamptz not null default now(),
  origem text not null default 'regras' check (origem in ('regras','ia','editado')),
  conteudo jsonb not null,
  texto text not null
);

create table if not exists config (
  chave text primary key,
  valor jsonb not null,
  atualizado_em timestamptz not null default now()
);
insert into config(chave, valor) values
  ('freq_alertas', '"1h"'),       -- 1h | 3h | 6h | desligado
  ('freq_noticias', '"1h"'),
  ('freq_normativas', '"1d"'),    -- 1d | desligado
  ('briefing_regras', 'true'),    -- briefing automático sem IA às 7h
  ('ia_briefing', 'false'),       -- briefing redigido por IA (exige API; desligado)
  ('ia_assistente', 'false'),
  ('retencao_dias', '180')
on conflict (chave) do nothing;

-- ========== SEGURANÇA (RLS) ==========
-- O coletor usa a chave de serviço (ignora RLS). Pessoas logadas só leem se tiverem perfil.
do $$
declare t text;
begin
  foreach t in array array['perfis','fontes','coletas_log','pedidos_coleta','ocorrencias','ocorrencia_eventos','favoritos',
                           'noticias','avisos_meteo','bases','operacoes','indicadores','indicadores_historico','briefings','config']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists leitura_membros on %I', t);
    if t not in ('favoritos','perfis') then
      execute format('create policy leitura_membros on %I for select to authenticated using (e_membro())', t);
    end if;
  end loop;
end $$;

drop policy if exists perfil_proprio on perfis;
create policy perfil_proprio on perfis for select to authenticated using (user_id = auth.uid() or e_admin());
drop policy if exists admin_gerencia_perfis on perfis;
create policy admin_gerencia_perfis on perfis for update to authenticated using (e_admin()) with check (e_admin());

drop policy if exists favoritos_proprios on favoritos;
create policy favoritos_proprios on favoritos for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and e_membro());

do $$
declare t text;
begin
  foreach t in array array['ocorrencias','bases','operacoes','indicadores','briefings']
  loop
    execute format('drop policy if exists equipe_edita on %I', t);
    execute format('create policy equipe_edita on %I for update to authenticated using (pode_editar()) with check (pode_editar())', t);
  end loop;
end $$;
drop policy if exists equipe_insere_operacao on operacoes;
create policy equipe_insere_operacao on operacoes for insert to authenticated with check (pode_editar());
drop policy if exists equipe_insere_evento on ocorrencia_eventos;
create policy equipe_insere_evento on ocorrencia_eventos for insert to authenticated with check (pode_editar());
drop policy if exists membro_pede_coleta on pedidos_coleta;
create policy membro_pede_coleta on pedidos_coleta for insert to authenticated with check (e_membro());
drop policy if exists admin_config on config;
create policy admin_config on config for update to authenticated using (e_admin()) with check (e_admin());
drop policy if exists admin_fontes on fontes;
create policy admin_fontes on fontes for update to authenticated using (e_admin()) with check (e_admin());

-- Limpeza automática de notícias antigas (sem IA): chamada pelo coletor diário.
create or replace function limpar_antigos() returns void language sql security definer set search_path = public as $$
  delete from noticias where coletado_em < now() - ((select (valor #>> '{}')::int from config where chave='retencao_dias') || ' days')::interval
    and ocorrencia_id is null;
  delete from avisos_meteo where fim < now() - interval '30 days';
$$;
