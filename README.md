# SITUA FN-SUS — Central de Inteligência Situacional e Resposta Rápida

Ferramenta de **apoio à gestão e ao monitoramento**, sem caráter oficial até autorização institucional.
Usa só dados públicos. A coleta automática **não usa IA** e roda de graça.

## Como funciona

```
GitHub Actions (grátis)            Supabase (grátis)              GitHub Pages (grátis)
coletor Python, sem IA     ──►     banco + login + perfis   ◄──   o app que você abre
 • INMET: de hora em hora           • notícias, ocorrências         • painel, alertas, radar,
 • notícias: de hora em hora          avisos, bases, operações        notícias, bases, operações,
 • normativas: 1x/dia (6h15)        • briefings diários               briefing, indicadores
 • briefing por regras: 6h15        • configurações                 • "Atualizar agora" (sem IA)
```

IA só entra quando **você** pede: os botões "Preparar para o Claude" copiam os dados do dia com as instruções, e você cola numa conversa com o Claude.

## Instalação (cerca de 20 minutos, uma vez só)

### 1. Supabase (banco e login)
1. Crie uma conta em https://supabase.com e clique em **New project**. Escolha uma senha forte e a região **South America (São Paulo)**.
2. Abra **SQL Editor** → **New query**, cole todo o conteúdo de `supabase/schema.sql` e clique em **Run**.
3. Repita com `supabase/seed.sql` (carga inicial verificada: bases, operações e indicadores com fontes).
4. Em **Authentication → Sign In / Providers**, **desative** "Allow new users to sign up". Assim só entra quem você cadastrar.
5. Em **Authentication → Users → Add user**, crie seu usuário (e-mail e senha, marque *Auto Confirm*). **O primeiro usuário vira administrador.**
6. Em **Project Settings → API** (ou **API Keys**), anote:
   - **Project URL**
   - **anon / publishable key** (pode ficar pública)
   - **service_role / secret key** (**secreta**: não cole em chat, e-mail ou no código)

### 2. GitHub (código, coleta e site)
1. Crie uma conta em https://github.com e um repositório **público** chamado `situa-fn-sus` (repositório público = GitHub Actions sem limite de minutos; o código não contém dados nem senhas).
2. Envie estes arquivos para o repositório (ou peça ao Claude para enviar, depois de conectar o GitHub nas configurações do Claude).
3. Em **Settings → Secrets and variables → Actions**:
   - aba **Secrets** → **New repository secret**: `SUPABASE_URL` (Project URL) e `SUPABASE_SERVICE_KEY` (service_role / secret key)
   - aba **Variables** → **New repository variable**: `SUPABASE_URL` (Project URL) e `SUPABASE_ANON_KEY` (anon key)
4. Em **Settings → Pages**, em *Source*, escolha **GitHub Actions**.
5. Em **Actions**, ative os workflows se o GitHub pedir. Rode **"Publicar o app no GitHub Pages"** e depois **"Coleta de hora em hora"** (botão *Run workflow*).
6. O endereço do app aparece em **Settings → Pages** (algo como `https://SEU-USUARIO.github.io/situa-fn-sus/`).
7. No Supabase, em **Authentication → URL Configuration**, coloque esse endereço em *Site URL* (necessário para "Esqueci a senha").

### 3. Botão "Atualizar agora" (opcional)
1. No GitHub: **Settings (do seu perfil) → Developer settings → Personal access tokens → Fine-grained tokens**. Crie um token só para o repositório `situa-fn-sus`, com permissão **Actions: Read and write**. Validade sugerida: 1 ano.
2. Instale a Supabase CLI e publique a função: `supabase functions deploy disparar-coleta --project-ref SEU_PROJECT_REF`
3. Em **Edge Functions → Secrets** do Supabase, crie `GITHUB_TOKEN` (o token) e `GITHUB_REPO` (`seu-usuario/situa-fn-sus`).

Sem esse passo, tudo funciona normalmente. O botão é só um atalho para não esperar a próxima hora.

## Abrir para a equipe depois
Cadastre cada pessoa em **Authentication → Add user**. Ela entra como **leitura**. Em **Configurações → Pessoas com acesso**, mude para **Equipe (edita)** quem puder classificar ocorrências e registrar operações.

## Custos
| Serviço | Plano | Uso previsto | Custo |
|---|---|---|---|
| GitHub Actions | gratuito, repositório público | ~1–2 min por hora | R$ 0 |
| GitHub Pages | gratuito | site estático | R$ 0 |
| Supabase | Free (500 MB, 50 mil usuários/mês; pausa após 1 semana sem atividade, o que a coleta horária evita) | poucos MB por mês; notícias antigas apagadas após 180 dias | R$ 0 |
| IA | não usada na rotina | só quando você cola no Claude | plano atual |

## Regras de qualidade embutidas
- Classificação automática sempre marcada como **análise automática**. A equipe pode registrar a classificação oficial.
- Notícia da imprensa que cita a FN-SUS **não** vira "acionamento confirmado": vira "potencial demanda de apoio federal".
- Duplicidades removidas por URL canônica e por título normalizado. Notícias do mesmo evento são agrupadas numa única ocorrência (tipo + UF, janela de 10 dias).
- Números de vítimas e desabrigados: guarda o maior valor divulgado e registra cada mudança na linha do tempo.
- Dado ausente aparece como **"Informação não disponível"**, nunca como zero.
- Fonte fora do ar aparece em **Configurações → Fontes monitoradas** e no briefing.

## Estrutura
- `collector/` coletor (Python): `config.py` (fontes e palavras-chave), `classify.py` (regras), `coletor.py` (coleta, ocorrências, briefing), `seed_data.json` (carga inicial com fontes)
- `supabase/` `schema.sql` (tabelas e segurança), `seed.sql`, `functions/disparar-coleta`
- `web/` o app (HTML, CSS e JS, sem build)
- `.github/workflows/` agendamentos
- `tests/` testes do coletor (`python -m pytest tests`)

Para adicionar uma fonte RSS ou palavra-chave, edite `collector/config.py`. Ela aparece sozinha na próxima coleta.

## Próximas etapas sugeridas
Coordenação (quadro de demandas, atas, prazos), execução e governança (metas MS × AgSUS), biblioteca normativa com upload, calendário, notificações por e-mail. A estrutura já está pronta para receber esses módulos.

Mapa das UFs: [@svg-maps/brazil](https://github.com/VictorCazanave/svg-maps), licença CC BY 4.0.
