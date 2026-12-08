/* SITUA FN-SUS — aplicativo web. Lê o banco (Supabase); nada aqui chama IA. */
{
'use strict';
const CFG = window.SITUA_CONFIG || {};
const PREVIA = !CFG.supabaseUrl;
const sb = PREVIA ? null : window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);

// ---------- utilidades ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ND = '<span class="nd">Informação não disponível</span>';
const nd = v => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) ? ND : esc(Array.isArray(v) ? v.join(', ') : v);
const fmtN = n => (n === null || n === undefined) ? null : Number(n).toLocaleString('pt-BR');
const H = 3600e3, agora = () => Date.now();
const dt = s => s ? new Date(s) : null;
function fmtData(s, hora = true) {
  const d = dt(s); if (!d || isNaN(d)) return null;
  return d.toLocaleString('pt-BR', hora ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }
    : { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' });
}
function rel(s) {
  const d = dt(s); if (!d) return '';
  const m = Math.round((agora() - d) / 60000);
  if (m < 1) return 'agora'; if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60); if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}
const urlSegura = u => /^https?:\/\//i.test(u || '') ? u : '#';
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 3800);
}
async function copiar(txt, msg = 'Copiado.') {
  try { await navigator.clipboard.writeText(txt); toast(msg); }
  catch { toast('Não consegui copiar automaticamente. Selecione o texto e copie.'); }
}
function baixar(nome, conteudo, tipo = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo + ';charset=utf-8' }));
  a.download = nome; document.body.appendChild(a); a.click(); a.remove();
}
function csv(linhas, colunas) {
  const c = v => '"' + String(Array.isArray(v) ? v.join('; ') : (v ?? '')).replace(/"/g, '""') + '"';
  return '﻿' + [colunas.map(x => c(x[1])).join(';'), ...linhas.map(l => colunas.map(x => c(typeof x[0] === 'function' ? x[0](l) : l[x[0]])).join(';'))].join('\n');
}

// ---------- vocabulário ----------
const CRIT = { vermelho: 'Situação crítica', laranja: 'Alerta', amarelo: 'Atenção', verde: 'Monitoramento de rotina' };
const ORD_CRIT = { verde: 0, amarelo: 1, laranja: 2, vermelho: 3 };
const SIT = {
  identificada: 'Emergência identificada', monitoramento: 'Requer monitoramento', potencial_apoio_federal: 'Potencial demanda de apoio federal',
  acionamento_avaliacao: 'Acionamento em avaliação', acionamento_confirmado: 'Acionamento confirmado da FN-SUS',
  operacao_andamento: 'Operação em andamento', encerrada: 'Situação encerrada'
};
const SIT_OP = { avaliacao: 'Em avaliação', mobilizacao_confirmada: 'Mobilização confirmada', andamento: 'Em andamento', concluida: 'Concluída', suspensa: 'Suspensa', nao_informada: 'Situação não informada' };
const SIT_BASE = { funcionamento: 'Em funcionamento', implantacao: 'Em implantação', prevista: 'Prevista', nao_informada: 'Situação não informada' };
const TIPO = {
  enchente: 'Enchente / inundação', deslizamento: 'Deslizamento', chuvas: 'Chuvas intensas / temporal', incendio: 'Incêndio florestal / queimada',
  estiagem: 'Seca / estiagem', calor: 'Calor extremo', epidemia: 'Epidemia / surto', emergencia_sanitaria: 'Emergência sanitária',
  humanitaria: 'Emergência humanitária', desastre_ambiental: 'Desastre ambiental', multiplas_vitimas: 'Múltiplas vítimas',
  indigena: 'Território indígena', rede_saude: 'Sobrecarga da rede de saúde', evento_climatico: 'Evento climático extremo'
};
const REGIAO = { Norte: ['AC', 'AP', 'AM', 'PA', 'RO', 'RR', 'TO'], Nordeste: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'], 'Centro-Oeste': ['DF', 'GO', 'MT', 'MS'], Sudeste: ['ES', 'MG', 'RJ', 'SP'], Sul: ['PR', 'RS', 'SC'] };
const UFS = Object.values(REGIAO).flat().sort();
const NOME_UF = Object.fromEntries((window.BR_MAP?.ufs || []).map(u => [u.id, u.nome]));
const CIDADES = { 'Brasília': [-15.79, -47.88], 'Porto Alegre': [-30.03, -51.23], 'Salvador': [-12.97, -38.5], 'Rio de Janeiro': [-22.91, -43.17],
  'Manaus': [-3.12, -60.02], 'Porto Velho': [-8.76, -63.9], 'Campo Grande': [-20.47, -54.62], 'Fortaleza': [-3.73, -38.53], 'Recife': [-8.05, -34.88], 'Belém': [-1.46, -48.49] };
const NUM = { afetados: 'População afetada', obitos: 'Óbitos', feridos: 'Feridos', desabrigados: 'Desabrigados', desalojados: 'Desalojados', casos: 'Casos', municipios: 'Municípios afetados' };

// ---------- estado ----------
const S = {
  user: null, papel: PREVIA ? 'admin' : null,
  d: { ocorrencias: [], noticias: [], avisos: [], bases: [], operacoes: [], indicadores: [], briefings: [], config: {}, fontes: [], log: [], favoritos: [], perfis: [], seed: null },
  f: { periodo: '7d', regiao: '', uf: '', tipo: '', situacao: '', busca: '', favoritos: false },
  camadas: { ocorrencias: true, bases: true, operacoes: true, avisos: false },
  menuRecolhido: false, carregadoEm: null
};
try { Object.assign(S.camadas, JSON.parse(localStorage.getItem('situa-camadas') || '{}')); S.menuRecolhido = localStorage.getItem('situa-menu') === '1'; } catch { }
const podeEditar = () => ['admin', 'equipe'].includes(S.papel);
const eAdmin = () => S.papel === 'admin';

// ---------- dados ----------
async function q(p) { const { data, error } = await p; if (error) throw error; return data || []; }
async function carregar() {
  if (PREVIA) {
    const seed = await (await fetch('data/seed.json')).json();
    Object.assign(S.d, { seed, bases: seed.bases, operacoes: seed.operacoes, indicadores: seed.indicadores,
      config: { freq_alertas: '1h', freq_noticias: '1h', freq_normativas: '1d', briefing_regras: true, ia_briefing: false, ia_assistente: false } });
    S.carregadoEm = new Date(); return;
  }
  const d30 = new Date(agora() - 30 * 24 * H).toISOString();
  const [oc, no, av, ba, op, ind, br, cf, fo, lg, fav, pf] = await Promise.all([
    q(sb.from('ocorrencias').select('*').gte('atualizado_em', d30).order('atualizado_em', { ascending: false }).limit(500)),
    q(sb.from('noticias').select('id,url,titulo,veiculo,fonte_id,publicado_em,coletado_em,resumo,categoria,temas,instituicoes,tipos_emergencia,ufs,numeros,relevancia,oficial,ocorrencia_id').gte('coletado_em', d30).order('coletado_em', { ascending: false }).limit(1500)),
    q(sb.from('avisos_meteo').select('*').gte('fim', new Date().toISOString()).order('inicio').limit(800)),
    q(sb.from('bases').select('*')), q(sb.from('operacoes').select('*')), q(sb.from('indicadores').select('*')),
    q(sb.from('briefings').select('*').order('data', { ascending: false }).limit(60)),
    q(sb.from('config').select('*')), q(sb.from('fontes').select('*').order('categoria')),
    q(sb.from('coletas_log').select('*').order('inicio', { ascending: false }).limit(25)),
    q(sb.from('favoritos').select('*')), q(sb.from('perfis').select('*'))
  ]);
  S.d.seed = S.d.seed || await fetch('data/seed.json').then(r => r.json()).catch(() => null);
  Object.assign(S.d, { ocorrencias: oc, noticias: no, avisos: av, bases: ba, operacoes: op, indicadores: ind, briefings: br, fontes: fo, log: lg, favoritos: fav, perfis: pf,
    config: Object.fromEntries(cf.map(c => [c.chave, c.valor])) });
  S.carregadoEm = new Date();
}

// ---------- filtros ----------
const PERIODO = { '24h': 24, '7d': 168, '30d': 720 };
function ufsFiltro() { return S.f.uf ? [S.f.uf] : S.f.regiao ? REGIAO[S.f.regiao] : null; }
function filtrarOc(lista, { ignorarSit = false } = {}) {
  const lim = agora() - PERIODO[S.f.periodo] * H, ufs = ufsFiltro(), b = S.f.busca.toLowerCase();
  const fav = new Set(S.d.favoritos.map(f => f.ocorrencia_id));
  return lista.filter(o => (dt(o.atualizado_em) >= lim)
    && (!ufs || (o.ufs || []).some(u => ufs.includes(u)))
    && (!S.f.tipo || o.tipo_emergencia === S.f.tipo)
    && (ignorarSit || !S.f.situacao || o.situacao === S.f.situacao)
    && (!b || (o.titulo + ' ' + (o.resumo || '')).toLowerCase().includes(b))
    && (!S.f.favoritos || fav.has(o.id)));
}
function filtrarNot(lista, extra = {}) {
  const lim = agora() - PERIODO[extra.periodo || S.f.periodo] * H, ufs = ufsFiltro(), b = (extra.busca ?? S.f.busca).toLowerCase();
  return lista.filter(n => dt(n.publicado_em || n.coletado_em) >= lim
    && (!ufs || (n.ufs || []).some(u => ufs.includes(u)))
    && (!S.f.tipo || (n.tipos_emergencia || []).includes(S.f.tipo))
    && (!b || (n.titulo + ' ' + (n.resumo || '') + ' ' + (n.veiculo || '')).toLowerCase().includes(b))
    && (!extra.inst || (n.instituicoes || []).includes(extra.inst))
    && (!extra.tema || (n.temas || []).includes(extra.tema))
    && (!extra.categoria || n.categoria === extra.categoria)
    && (!extra.oficial || n.oficial));
}
const opt = (v, rot, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(rot)}</option>`;
function barraFiltros({ situacao = true, busca = false, favoritos = false } = {}) {
  return `<div class="filtros" data-filtros>
    <select data-f="periodo" aria-label="Período">${opt('24h', 'Últimas 24 horas', S.f.periodo)}${opt('7d', 'Últimos 7 dias', S.f.periodo)}${opt('30d', 'Últimos 30 dias', S.f.periodo)}</select>
    <select data-f="regiao" aria-label="Região">${opt('', 'Todas as regiões', S.f.regiao)}${Object.keys(REGIAO).map(r => opt(r, r, S.f.regiao)).join('')}</select>
    <select data-f="uf" aria-label="UF">${opt('', 'Todas as UFs', S.f.uf)}${UFS.map(u => opt(u, u + ' — ' + (NOME_UF[u] || ''), S.f.uf)).join('')}</select>
    <select data-f="tipo" aria-label="Tipo de emergência">${opt('', 'Todos os tipos', S.f.tipo)}${Object.entries(TIPO).map(([k, v]) => opt(k, v, S.f.tipo)).join('')}</select>
    ${situacao ? `<select data-f="situacao" aria-label="Situação">${opt('', 'Todas as situações', S.f.situacao)}${Object.entries(SIT).map(([k, v]) => opt(k, v, S.f.situacao)).join('')}</select>` : ''}
    ${busca ? `<input type="search" data-f="busca" placeholder="Buscar…" value="${esc(S.f.busca)}" aria-label="Buscar">` : ''}
    ${favoritos ? `<label class="selo"><input type="checkbox" data-f="favoritos"${S.f.favoritos ? ' checked' : ''}> Só favoritas</label>` : ''}
    ${(S.f.uf || S.f.regiao || S.f.tipo || S.f.situacao || S.f.busca || S.f.favoritos) ? '<button class="btn peq" data-acao="limpar-filtros">Limpar filtros</button>' : ''}
  </div>`;
}

// ---------- componentes ----------
const seloCrit = (c, origem) => `<span class="selo crit-${esc(c)}">${esc(CRIT[c] || c)}</span>${origem === 'automatica' ? ' <span class="selo auto" title="Classificação automática por regras; não é classificação oficial">análise automática</span>' : ''}`;
const seloSit = (s, origem) => `<span class="selo${origem === 'automatica' ? ' auto' : ''}" title="${origem === 'automatica' ? 'Sugestão automática — verificar' : 'Registrado pela equipe'}">${esc(SIT[s] || s)}</span>`;
function itemOc(o) {
  const fav = S.d.favoritos.some(f => f.ocorrencia_id === o.id);
  return `<li><span class="ponto bg-${esc(o.criticidade)}" aria-hidden="true"></span><div class="corpo">
    <a class="tit" href="#ocorrencia-${o.id}">${esc(o.titulo)}</a>
    <div class="meta">${seloSit(o.situacao, o.situacao_origem)} <span>${esc(TIPO[o.tipo_emergencia] || o.tipo_emergencia)}</span><span>${o.qtd_noticias === 1 ? "1 publicação" : (o.qtd_noticias || 0) + " publicações"}</span><span>atualizada ${esc(rel(o.atualizado_em))}</span></div>
    ${o.resumo ? `<div class="meta">${esc(o.resumo)}</div>` : ''}</div>
    ${PREVIA ? '' : `<button class="estrela${fav ? ' on' : ''}" data-acao="favorito" data-id="${o.id}" aria-label="${fav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}">${fav ? '★' : '☆'}</button>`}</li>`;
}
function itemNot(n) {
  const novo = agora() - dt(n.publicado_em || n.coletado_em) < 24 * H;
  return `<li><div class="corpo"><a class="tit" href="${esc(urlSegura(n.url))}" target="_blank" rel="noopener">${esc(n.titulo)}</a>
    <div class="meta"><span>${esc(n.veiculo || 'Fonte')}</span><span>${esc(fmtData(n.publicado_em) || 'data não informada')}</span>
    ${novo ? '<span class="selo">últimas 24h</span>' : ''}${n.oficial ? '<span class="selo of">fonte oficial</span>' : ''}
    ${(n.instituicoes || []).filter(i => i === 'FN-SUS' || i === 'AgSUS').map(i => `<span class="selo">${esc(i)}</span>`).join('')}
    ${(n.ufs || []).length ? `<span>${esc(n.ufs.join(', '))}</span>` : ''}
    ${n.ocorrencia_id ? `<a href="#ocorrencia-${n.ocorrencia_id}">ver ocorrência</a>` : ''}</div>
    ${n.resumo ? `<div class="meta">${esc(n.resumo)}</div>` : ''}</div></li>`;
}
const lista = (itens, fn, vazio) => itens.length ? `<ul class="lista">${itens.map(fn).join('')}</ul>` : `<p class="vazio">${vazio}</p>`;
const kpi = (rot, valor, ref = '', cls = '') => `<div class="kpi ${cls}"><div class="num${valor === null ? ' nd' : ''}">${valor === null ? 'Informação não disponível' : esc(valor)}</div><div class="rot">${esc(rot)}</div>${ref ? `<div class="ref">${ref}</div>` : ''}</div>`;
const faixaPrevia = () => PREVIA ? `<div class="aviso-faixa"><b>Modo prévia.</b> Mostrando só a carga inicial verificada (bases, operações e indicadores com fontes). Alertas, notícias, avisos do INMET e briefing aparecem quando o banco e a coleta automática forem conectados — veja o guia de instalação.</div>` : '';
function vazioColeta(txt) { return PREVIA ? 'Aguardando a conexão da coleta automática.' : txt; }

// ---------- mapa ----------
function mapa(id, alt = 520) {
  const m = window.BR_MAP;
  return `<div class="mapa-box"><svg class="mapa" id="${id}" viewBox="${m.viewBox}" role="img" aria-label="Mapa do Brasil por UF" style="max-height:${alt}px">
    <g class="ufs">${m.ufs.map(u => `<path id="${id}-${u.id}" data-uf="${u.id}" d="${u.d}"><title>${esc(u.nome)}</title></path>`).join('')}</g><g class="marcs"></g></svg><div class="dica"></div></div>`;
}
const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
function projetor(svg) {
  const b = svg.querySelector('.ufs').getBBox();
  const W = -73.99, E = -34.79, N = 5.27, Sul = -33.75;
  return (lat, lon) => [b.x + (lon - W) / (E - W) * b.width, b.y + (merc(N) - merc(lat)) / (merc(N) - merc(Sul)) * b.height];
}
function centro(svg, uf) { const p = svg.querySelector(`[data-uf="${uf}"]`); if (!p) return null; const b = p.getBBox(); return [b.x + b.width / 2, b.y + b.height / 2]; }
function pintarMapa(id, { cores = {}, marcadores = [] }) {
  const svg = document.getElementById(id); if (!svg) return;
  svg.querySelectorAll('path').forEach(p => { p.setAttribute('class', cores[p.dataset.uf] ? 'f-' + cores[p.dataset.uf] : ''); });
  const proj = projetor(svg), g = svg.querySelector('.marcs');
  g.innerHTML = marcadores.map(mk => {
    const pos = mk.latlon ? proj(...mk.latlon) : centro(svg, mk.uf); if (!pos) return '';
    const [x, y] = [pos[0] + (mk.dx || 0), pos[1] + (mk.dy || 0)];
    return `<g class="marc" data-tip="${esc(mk.tip)}" ${mk.href ? `data-href="${esc(mk.href)}"` : ''}>${mk.svg(x, y)}</g>`;
  }).join('');
  const dica = svg.parentElement.querySelector('.dica');
  svg.onmousemove = e => {
    const alvo = e.target.closest('[data-tip],[data-uf]');
    if (!alvo) { dica.style.display = 'none'; return; }
    const txt = alvo.dataset.tip || (NOME_UF[alvo.dataset.uf] + (alvo.dataset.extra || ''));
    const r = svg.parentElement.getBoundingClientRect();
    dica.textContent = txt; dica.style.display = 'block';
    dica.style.left = Math.min(e.clientX - r.left + 12, r.width - 200) + 'px'; dica.style.top = (e.clientY - r.top + 12) + 'px';
  };
  svg.onmouseleave = () => { dica.style.display = 'none'; };
  svg.onclick = e => {
    const mk = e.target.closest('[data-href]'); if (mk) { location.hash = mk.dataset.href; return; }
    const p = e.target.closest('[data-uf]'); if (p) { S.f.uf = p.dataset.uf; S.f.regiao = ''; location.hash = 'alertas'; render(); }
  };
}
const corBase = { funcionamento: '#1351b4', implantacao: '#8fc1ff', prevista: '#ffffff', nao_informada: '#b0b8c4' };
function marcBase(b) {
  const ll = CIDADES[b.cidade];
  return { latlon: ll, uf: ll ? null : b.uf, tip: `${b.nome} — ${b.cidade}/${b.uf} · ${SIT_BASE[b.situacao]}`, href: 'base-' + b.id,
    svg: (x, y) => b.tipo === 'sede'
      ? `<rect x="${x - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="#0b1f3a" stroke="#fff" stroke-width="2"/>`
      : `<circle cx="${x}" cy="${y}" r="7.5" fill="${corBase[b.situacao]}" stroke="#0b1f3a" stroke-width="2.2"/>` };
}
function marcOp(o, i) {
  return { uf: o.uf, dx: 10, dy: -10 + i * 4, tip: `Operação: ${o.nome} · ${SIT_OP[o.situacao]}`, href: 'operacao-' + o.id,
    svg: (x, y) => `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#d0021b" stroke-width="2.5" stroke-dasharray="3 2"/><circle cx="${x}" cy="${y}" r="3" fill="#d0021b"/>` };
}
function coresOc(ocs) {
  const c = {};
  for (const o of ocs) for (const u of o.ufs || []) if (!c[u] || ORD_CRIT[o.criticidade] > ORD_CRIT[c[u]]) c[u] = o.criticidade;
  return c;
}
function coresAvisos(av) {
  const c = {}, ord = { amarelo: 1, laranja: 2, vermelho: 3 };
  for (const a of av) for (const u of a.ufs || []) if (!c[u] || ord[a.severidade] > ord[c[u]]) c[u] = a.severidade;
  return c;
}
const opsAtivas = () => S.d.operacoes.filter(o => ['avaliacao', 'mobilizacao_confirmada', 'andamento'].includes(o.situacao));
const legendaMapa = `<div class="legenda"><span><span class="ponto bg-vermelho"></span>Crítica</span><span><span class="ponto bg-laranja"></span>Alerta</span><span><span class="ponto bg-amarelo"></span>Atenção</span>
  <span><svg width="14" height="14"><circle cx="7" cy="7" r="5.5" fill="#1351b4" stroke="#0b1f3a" stroke-width="2"/></svg>Base em funcionamento</span>
  <span><svg width="14" height="14"><circle cx="7" cy="7" r="5.5" fill="#fff" stroke="#0b1f3a" stroke-width="2"/></svg>Base prevista</span>
  <span><svg width="14" height="14"><rect x="1" y="1" width="12" height="12" rx="3" fill="#0b1f3a"/></svg>Sede</span>
  <span><svg width="16" height="16"><circle cx="8" cy="8" r="6" fill="none" stroke="#d0021b" stroke-width="2" stroke-dasharray="3 2"/></svg>Operação ativa</span></div>`;
function desenharMapaPainel(id, ocs) {
  const marc = [];
  if (S.camadas.bases) marc.push(...S.d.bases.map(marcBase));
  if (S.camadas.operacoes) marc.push(...opsAtivas().map(marcOp));
  const cores = S.camadas.avisos ? coresAvisos(S.d.avisos) : S.camadas.ocorrencias ? coresOc(ocs) : {};
  pintarMapa(id, { cores, marcadores: marc });
}
const camadasCtl = () => `<div class="camadas">${[['ocorrencias', 'Emergências'], ['avisos', 'Riscos climáticos (INMET)'], ['bases', 'Bases regionais'], ['operacoes', 'Operações ativas']]
  .map(([k, r]) => `<label><input type="checkbox" data-camada="${k}"${S.camadas[k] ? ' checked' : ''}> ${r}</label>`).join('')}</div>`;

// ---------- gráfico simples ----------
function grafSerie(id, series) {
  const svg = document.getElementById(id); if (!svg) return;
  const draw = () => {
    const W = svg.clientWidth, Hh = svg.clientHeight, p = { l: 30, r: 8, t: 10, b: 22 };
    const n = series[0].v.length, max = Math.max(1, ...series.flatMap(s => s.v));
    const x = i => p.l + i * (W - p.l - p.r) / Math.max(1, n - 1), y = v => Hh - p.b - v / max * (Hh - p.t - p.b);
    let s = `<line x1="${p.l}" x2="${W - p.r}" y1="${y(0)}" y2="${y(0)}" stroke="var(--linha)"/><text x="4" y="${y(max) + 4}" font-size="11" fill="var(--ink2)">${max}</text><text x="4" y="${y(0) + 4}" font-size="11" fill="var(--ink2)">0</text>`;
    series[0].rot.forEach((r, i) => { if (W > 520 ? i % 2 === 0 : i % 4 === 0) s += `<text x="${x(i)}" y="${Hh - 6}" font-size="10.5" text-anchor="middle" fill="var(--ink2)">${esc(r)}</text>`; });
    for (const se of series) s += `<polyline fill="none" stroke="${se.cor}" stroke-width="2.4" points="${se.v.map((v, i) => x(i) + ',' + y(v)).join(' ')}"/>` + se.v.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="2.6" fill="${se.cor}"><title>${esc(se.rot[i])}: ${v} ${esc(se.nome)}</title></circle>`).join('');
    svg.innerHTML = s;
  };
  draw(); new ResizeObserver(draw).observe(svg);
}
function porDia(itens, campo, dias = 14) {
  const rot = [], v = [];
  for (let i = dias - 1; i >= 0; i--) {
    const d = new Date(agora() - i * 24 * H), chave = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    rot.push(chave.slice(0, 5)); v.push(itens.filter(x => x[campo] && new Date(x[campo]).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) === chave).length);
  }
  return { rot, v };
}

// ================= VIEWS =================
const VIEWS = {};
const ind = id => S.d.indicadores.find(i => i.id === id);
const indTxt = i => i ? `${i.prefixo ? i.prefixo + ' ' : ''}${fmtN(i.valor)}` : null;
const refInd = i => i ? `${esc(i.referencia)} · <a href="${esc(urlSegura(i.fonte_url))}" target="_blank" rel="noopener">fonte</a>` : '';

VIEWS.painel = () => {
  const ocs = filtrarOc(S.d.ocorrencias), ativas = ocs.filter(o => o.situacao !== 'encerrada');
  const d24 = agora() - 24 * H;
  const novas24 = S.d.ocorrencias.filter(o => dt(o.inicio) >= d24).length, avisos24 = S.d.avisos.filter(a => dt(a.coletado_em) >= d24).length;
  const opsConf = S.d.operacoes.filter(o => ['mobilizacao_confirmada', 'andamento'].includes(o.situacao));
  const autoConf = ativas.filter(o => o.situacao === 'acionamento_confirmado').length;
  const bf = S.d.bases.filter(b => b.tipo !== 'sede' && b.situacao === 'funcionamento'), bp = S.d.bases.filter(b => ['implantacao', 'prevista'].includes(b.situacao));
  const ufsAtivas = new Set(ativas.flatMap(o => o.ufs || []));
  const afetados = ativas.reduce((s, o) => s + ((o.numeros || {}).afetados || 0), 0);
  const prioridade = [...ativas].sort((a, b) => ORD_CRIT[b.criticidade] - ORD_CRIT[a.criticidade] || dt(b.atualizado_em) - dt(a.atualizado_em));
  const nots = filtrarNot(S.d.noticias);
  const fn = nots.filter(n => (n.instituicoes || []).includes('FN-SUS')), ag = nots.filter(n => (n.instituicoes || []).includes('AgSUS'));
  const ultimo = S.d.log.find(l => l.fim), br = S.d.briefings[0];
  const panorama = br ? br.texto.split('## ')[1]?.split('\n').slice(1).filter(Boolean).map(l => `<li>${esc(l.replace(/^- /, ''))}</li>`).join('') : '';
  return `${faixaPrevia()}${barraFiltros()}
  <div class="grade-kpi">
    ${kpi('Emergências em monitoramento', PREVIA ? null : ativas.length, 'ocorrências ativas no período e filtro')}
    ${kpi('Ocorrências críticas', PREVIA ? null : ativas.filter(o => o.criticidade === 'vermelho').length, 'análise automática + ajustes da equipe', 'vermelho')}
    ${kpi('Novos alertas em 24h', PREVIA ? null : novas24 + avisos24, PREVIA ? '' : `${novas24} ocorrências novas + ${avisos24} avisos INMET`, 'laranja')}
    ${kpi('Acionamentos confirmados da FN-SUS', opsConf.length, `operações registradas com fonte${autoConf ? ` · +${autoConf} sugestão(ões) automática(s) a verificar` : ''}`)}
    ${kpi('Operações em andamento', opsAtivas().length, 'inclui “em avaliação” quando informado')}
    ${kpi('Missões concluídas registradas', S.d.operacoes.filter(o => o.situacao === 'concluida').length, `total histórico: ${esc(indTxt(ind('missoes-total-15anos')) || 'n/d')} missões (MS)`)}
    ${kpi('Bases regionais em funcionamento', bf.length, 'de 9 previstas, mais a sede em Brasília', 'verde')}
    ${kpi('Bases em implantação ou previstas', bp.length, 'conforme divulgação do MS')}
    ${kpi('UFs com emergência ativa', PREVIA ? null : ufsAtivas.size, ufsAtivas.size ? esc([...ufsAtivas].sort().join(', ')) : '')}
    ${kpi('Profissionais mobilizados', indTxt(ind('profissionais-2023-2026')), refInd(ind('profissionais-2023-2026')))}
    ${kpi('Usuários atendidos', indTxt(ind('atendimentos-2023-2026')), refInd(ind('atendimentos-2023-2026')))}
    ${kpi('Procedimentos assistenciais', null, 'sem fonte pública consolidada')}
    ${kpi('População afetada (emergências ativas)', afetados ? fmtN(afetados) : null, 'soma do divulgado em notícias; não é população atendida')}
    ${kpi('Investimentos realizados', null, 'sem fonte pública consolidada')}
  </div>
  <div class="duas">
    <section class="card"><div class="cab"><h2>Mapa da situação</h2><small>${ultimo ? 'Coleta: ' + esc(fmtData(ultimo.fim)) : ''}</small></div>
      ${camadasCtl()}${mapa('mapa-painel')}${legendaMapa}</section>
    <div class="pilha">
      <section class="card"><div class="cab"><h2>Alertas prioritários</h2><a href="#alertas">Central de alertas</a></div>
        ${lista(prioridade.filter(o => ORD_CRIT[o.criticidade] >= 2).slice(0, 6), itemOc, vazioColeta('Nenhuma ocorrência em alerta ou crítica no filtro atual.'))}</section>
      <section class="card"><div class="cab"><h2>Últimas 24 horas</h2><a href="#briefing">Briefing</a></div>
        ${panorama ? `<ul class="lista">${panorama}</ul><p class="meta">Do briefing de ${esc(fmtData(br.gerado_em))}</p>` : `<p class="vazio">${vazioColeta('O resumo aparece após o primeiro briefing (às 7h).')}</p>`}</section>
    </div>
  </div>
  <div class="tres">
    <section class="card"><div class="cab"><h2>Principais emergências</h2></div>${lista(prioridade.slice(0, 6), itemOc, vazioColeta('Sem ocorrências no período.'))}</section>
    <section class="card"><div class="cab"><h2>Últimas da FN-SUS</h2><a href="#noticias" data-acao="ir-noticias" data-inst="FN-SUS">todas</a></div>${lista(fn.slice(0, 6), itemNot, vazioColeta('Sem publicações no período.'))}</section>
    <section class="card"><div class="cab"><h2>Últimas da AgSUS</h2><a href="#noticias" data-acao="ir-noticias" data-inst="AgSUS">todas</a></div>${lista(ag.slice(0, 6), itemNot, vazioColeta('Sem publicações no período.'))}</section>
  </div>
  <div class="duas">
    <section class="card"><div class="cab"><h2>Evolução — últimos 14 dias</h2></div>
      ${PREVIA ? `<p class="vazio">${vazioColeta()}</p>` : `<div class="fig"><svg id="graf-evol"></svg></div><div class="legenda"><span><span class="ponto" style="background:#d0021b"></span>Ocorrências novas</span><span><span class="ponto" style="background:#1351b4"></span>Publicações coletadas</span></div>`}</section>
    <section class="card"><div class="cab"><h2>Operações em destaque</h2><a href="#operacoes">todas</a></div>${lista([...S.d.operacoes].sort((a, b) => String(b.inicio).localeCompare(String(a.inicio))).slice(0, 4), itemOp, 'Nenhuma operação registrada.')}</section>
  </div>`;
};
VIEWS.painel.depois = () => {
  desenharMapaPainel('mapa-painel', filtrarOc(S.d.ocorrencias).filter(o => o.situacao !== 'encerrada'));
  if (!PREVIA) { const a = porDia(S.d.ocorrencias, 'inicio'), b = porDia(S.d.noticias, 'coletado_em');
    grafSerie('graf-evol', [{ nome: 'ocorrências', cor: '#d0021b', ...a }, { nome: 'publicações', cor: '#1351b4', ...b }]); }
};

VIEWS.alertas = () => {
  const ocs = filtrarOc(S.d.ocorrencias).sort((a, b) => ORD_CRIT[b.criticidade] - ORD_CRIT[a.criticidade] || dt(b.atualizado_em) - dt(a.atualizado_em));
  const cont = Object.fromEntries(Object.keys(CRIT).map(c => [c, ocs.filter(o => o.criticidade === c).length]));
  return `${faixaPrevia()}${barraFiltros({ busca: true, favoritos: !PREVIA })}
  <div class="grade-kpi">${['vermelho', 'laranja', 'amarelo', 'verde'].map(c => kpi(CRIT[c], PREVIA ? null : cont[c], '', c)).join('')}</div>
  <div class="duas"><section class="card"><div class="cab"><h2>Ocorrências (${ocs.length})</h2><button class="btn peq" data-acao="csv-ocorrencias">Exportar CSV</button></div>
    ${lista(ocs, itemOc, vazioColeta('Nenhuma ocorrência no filtro atual.'))}</section>
  <aside class="pilha"><section class="card"><h2>Como ler</h2>
    <p><b>Criticidade</b>: ${Object.entries(CRIT).reverse().map(([k, v]) => `<span class="selo crit-${k}">${v}</span>`).join(' ')}</p>
    <p class="meta">As cores e situações marcadas como <span class="selo auto">análise automática</span> vêm de regras sobre as publicações (decretos, números divulgados, menções oficiais). São apoio à análise e não substituem a classificação oficial.</p>
    <ul class="lista">${Object.entries(SIT).map(([k, v]) => `<li><div class="corpo"><b>${esc(v)}</b><div class="meta">${esc({
      identificada: 'Evento detectado nas fontes.', monitoramento: 'Evento com potencial impacto à saúde; acompanhar.',
      potencial_apoio_federal: 'Indícios de demanda federal (decreto de calamidade, menção na imprensa). Não é acionamento.',
      acionamento_avaliacao: 'Somente quando informado oficialmente.', acionamento_confirmado: 'Fonte oficial informa mobilização. Se automático, confirmar.',
      operacao_andamento: 'Equipes em campo.', encerrada: 'Sem atuação ou monitoramento ativo.' }[k])}</div></div></li>`).join('')}</ul></section></aside></div>`;
};

async function detalheOcorrencia(id) {
  const o = S.d.ocorrencias.find(x => x.id === id);
  if (!o) return `<p>Ocorrência não encontrada (pode ter mais de 30 dias). <a href="#alertas">Voltar</a></p>`;
  let eventos = [], nots = S.d.noticias.filter(n => n.ocorrencia_id === id);
  try {
    eventos = await q(sb.from('ocorrencia_eventos').select('*').eq('ocorrencia_id', id).order('quando', { ascending: false }).limit(200));
    nots = await q(sb.from('noticias').select('*').eq('ocorrencia_id', id).order('publicado_em', { ascending: false }).limit(100));
  } catch (e) { console.warn(e); }
  const n = o.numeros || {}, fav = S.d.favoritos.find(f => f.ocorrencia_id === id);
  const veiculos = [...new Set(nots.map(x => x.veiculo).filter(Boolean))];
  const temRede = nots.some(x => (x.tipos_emergencia || []).includes('rede_saude'));
  const ficha = [
    ['Localização (UF)', nd(o.ufs)], ['Municípios afetados', o.municipios?.length ? esc(o.municipios.join(', ')) : (n.municipios ? fmtN(n.municipios) + ' (divulgado)' : ND)],
    ['Início (primeira publicação)', nd(fmtData(o.inicio))], ['Última atualização', nd(fmtData(o.atualizado_em))],
    ['Tipo de emergência', nd(TIPO[o.tipo_emergencia] || o.tipo_emergencia)], ['Nível de criticidade', seloCrit(o.criticidade, o.criticidade_origem)],
    ['População afetada', nd(fmtN(n.afetados))], ['Óbitos', nd(fmtN(n.obitos))], ['Feridos', nd(fmtN(n.feridos))],
    ['Desabrigados', nd(fmtN(n.desabrigados))], ['Desalojados', nd(fmtN(n.desalojados))], ['Casos (doenças)', nd(fmtN(n.casos))],
    ['Impactos sobre serviços de saúde', temRede ? 'Há publicações sobre impacto na rede (ver notícias)' : ND], ['Estabelecimentos de saúde afetados', ND],
    ['Situação do apoio federal', seloSit(o.situacao, o.situacao_origem)],
    ['Acionamento da FN-SUS', ['acionamento_confirmado', 'operacao_andamento'].includes(o.situacao) ? seloSit(o.situacao, o.situacao_origem) : (o.menciona_fnsus ? 'Mencionada em publicações, sem confirmação' : 'Sem registro')],
    ['Participação da AgSUS', o.menciona_agsus ? 'Mencionada em publicação — verificar' : ND]
  ].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('');
  return `<a class="btn peq voltar" href="#alertas">← Central de alertas</a>
  <div class="cab"><h1>${esc(o.titulo)}</h1><div class="acoes">
    ${PREVIA ? '' : `<button class="btn peq" data-acao="favorito" data-id="${o.id}">${fav ? '★ Favorita' : '☆ Favoritar'}</button>`}
    <button class="btn peq" data-acao="claude-ocorrencia" data-id="${o.id}">Preparar para o Claude</button></div></div>
  <p class="meta">Os números são os maiores valores divulgados nas publicações coletadas e podem mudar. Confira sempre a fonte original.</p>
  <dl class="ficha">${ficha}</dl>
  <div class="duas">
    <div class="pilha">
      <section class="card"><h2>Resumo e contextualização</h2><p>${o.resumo ? esc(o.resumo) : ND}</p>${o.observacoes ? `<h3>Observações da equipe</h3><p>${esc(o.observacoes)}</p>` : ''}
        <p class="meta">Medidas adotadas pelas autoridades e atuação dos órgãos: ver publicações relacionadas. Resumo redigido só sob demanda (botão “Preparar para o Claude”).</p></section>
      ${podeEditar() && !PREVIA ? `<section class="card"><h2>Classificação oficial da equipe</h2>
        <div class="form-linha"><label>Situação<select id="ed-sit">${Object.entries(SIT).map(([k, v]) => opt(k, v, o.situacao)).join('')}</select></label>
        <label>Criticidade<select id="ed-crit">${Object.entries(CRIT).map(([k, v]) => opt(k, v, o.criticidade)).join('')}</select></label></div>
        <label class="meta" for="ed-obs">Observação (fica na linha do tempo)</label><textarea id="ed-obs" placeholder="Ex.: confirmado com a Diretoria da FN-SUS por telefone às 10h">${esc(o.observacoes || '')}</textarea>
        <p><button class="btn prim" data-acao="salvar-ocorrencia" data-id="${o.id}">Salvar como classificação da equipe</button></p></section>` : ''}
      ${fav ? `<section class="card"><h2>Minha anotação</h2><textarea id="nota-fav">${esc(fav.nota || '')}</textarea><p><button class="btn" data-acao="salvar-nota" data-id="${o.id}">Salvar anotação</button></p></section>` : ''}
      <section class="card"><h2>Publicações relacionadas (${nots.length})</h2>${lista(nots, itemNot, 'Nenhuma publicação vinculada.')}
        <h3>Fontes consultadas</h3><p>${veiculos.length ? esc(veiculos.join(' · ')) : ND}</p></section>
    </div>
    <section class="card"><h2>Linha do tempo</h2>${eventos.length ? `<ul class="linha-tempo">${eventos.map(e => `<li class="${esc(e.tipo)}"><time>${esc(fmtData(e.quando))}${e.autor && e.autor !== 'coletor' ? ' · ' + esc(e.autor) : ''}</time>${esc(e.texto)}${e.url ? ` <a href="${esc(urlSegura(e.url))}" target="_blank" rel="noopener">fonte</a>` : ''}</li>`).join('')}</ul>` : '<p class="vazio">Sem eventos.</p>'}</section>
  </div>`;
}

VIEWS.radar = () => {
  const av = S.d.avisos, graves = av.filter(a => a.severidade !== 'amarelo');
  const d48 = agora() - 48 * H, d72 = agora() - 72 * H;
  const emAlta = S.d.ocorrencias.filter(o => o.situacao !== 'encerrada' && ORD_CRIT[o.criticidade] >= 2 && dt(o.atualizado_em) >= d48);
  const decretos = S.d.noticias.filter(n => (n.temas || []).includes('Decretos de emergência') && dt(n.publicado_em || n.coletado_em) >= d72);
  const grupos = {};
  for (const a of graves) { const k = a.severidade + '|' + a.evento; grupos[k] = grupos[k] || { ...a, ufsT: new Set() }; (a.ufs || []).forEach(u => grupos[k].ufsT.add(u)); }
  const porDiaAv = {};
  for (const a of av) { const d = fmtData(a.inicio, false) || 'sem data'; (porDiaAv[d] = porDiaAv[d] || []).push(a); }
  const sevSelo = s => `<span class="selo crit-${s}">${{ vermelho: 'Grande perigo', laranja: 'Perigo', amarelo: 'Perigo potencial' }[s]}</span>`;
  const itemPrev = a => '<li><div class="corpo">' + sevSelo(a.severidade) + ' <b>' + esc(a.evento) + '</b><div class="meta"><span>' + esc([...a.ufsT].sort().join(', ') || 'UF não identificada') + '</span><span>até ' + esc(fmtData(a.fim) || 'n/d') + '</span><span class="selo">Previsão</span></div></div></li>';
  const prevs = Object.values(grupos).sort((x, y) => (y.severidade === 'vermelho' ? 1 : 0) - (x.severidade === 'vermelho' ? 1 : 0)).slice(0, 10);
  const listaPrev = lista(prevs, itemPrev, vazioColeta('Nenhum aviso de perigo ou grande perigo vigente.'));
  return `${faixaPrevia()}
  <p class="meta">Três tipos de informação, sempre separados: <span class="selo">Previsão</span> avisos oficiais do INMET · <span class="selo auto">Análise de risco</span> regras automáticas do SITUA · <span class="selo of">Ocorrência</span> fato publicado.</p>
  <div class="duas">
    <section class="card"><div class="cab"><h2>Mapa de riscos — avisos vigentes e próximos dias</h2></div>${mapa('mapa-radar')}
      <div class="legenda"><span><span class="ponto bg-vermelho"></span>Grande perigo</span><span><span class="ponto bg-laranja"></span>Perigo</span><span><span class="ponto bg-amarelo"></span>Perigo potencial</span><span>Fonte: INMET</span></div></section>
    <section class="card"><h2>O que devemos monitorar nos próximos dias?</h2>
      <h3>Previsões oficiais (INMET)</h3>${listaPrev}
      <h3>Situações em agravamento (48h)</h3>${lista(emAlta.slice(0, 6), itemOc, vazioColeta('Nenhuma ocorrência em alerta atualizada nas últimas 48h.'))}
      <h3>Decretos de emergência publicados (72h)</h3>${lista(decretos.slice(0, 6), itemNot, vazioColeta('Nenhum decreto identificado.'))}
    </section></div>
  <section class="card"><div class="cab"><h2>Avisos meteorológicos por dia de início</h2><small>${av.length} avisos vigentes ou futuros</small></div>
    ${Object.keys(porDiaAv).length ? `<div class="scroll"><table><thead><tr><th>Início</th><th>Severidade</th><th>Evento</th><th>UFs</th><th>Fim</th><th></th></tr></thead><tbody>
    ${Object.entries(porDiaAv).flatMap(([d, l]) => l.map(a => `<tr><td>${esc(d)}</td><td>${sevSelo(a.severidade)}</td><td>${esc(a.evento)}</td><td>${esc((a.ufs || []).join(', ') || 'n/d')}</td><td>${esc(fmtData(a.fim) || 'n/d')}</td><td>${a.link ? `<a href="${esc(urlSegura(a.link))}" target="_blank" rel="noopener">aviso</a>` : ''}</td></tr>`)).join('')}</tbody></table></div>` : `<p class="vazio">${vazioColeta('Nenhum aviso vigente.')}</p>`}</section>`;
};
VIEWS.radar.depois = () => pintarMapa('mapa-radar', { cores: coresAvisos(S.d.avisos), marcadores: S.d.bases.map(marcBase) });

const NF = { inst: '', tema: '', categoria: '', oficial: false, periodo: '7d', busca: '' };
VIEWS.noticias = () => {
  const nots = filtrarNot(S.d.noticias, NF).sort((a, b) => dt(b.publicado_em || b.coletado_em) - dt(a.publicado_em || a.coletado_em));
  const temas = [...new Set(S.d.noticias.flatMap(n => n.temas || []))].sort();
  const n24 = nots.filter(n => agora() - dt(n.publicado_em || n.coletado_em) < 24 * H).length;
  return `${faixaPrevia()}<div class="filtros">
    <input type="search" data-nf="busca" placeholder="Buscar em títulos, resumos e veículos" value="${esc(NF.busca)}" aria-label="Buscar notícias">
    <select data-nf="periodo">${opt('24h', 'Últimas 24 horas', NF.periodo)}${opt('7d', 'Últimos 7 dias', NF.periodo)}${opt('30d', 'Últimos 30 dias', NF.periodo)}</select>
    <select data-nf="inst">${opt('', 'Todas as instituições', NF.inst)}${['FN-SUS', 'AgSUS', 'Ministério da Saúde', 'Defesa Civil', 'INMET', 'Anvisa', 'Fiocruz'].map(i => opt(i, i, NF.inst)).join('')}</select>
    <select data-nf="tema">${opt('', 'Todos os temas', NF.tema)}${temas.map(t => opt(t, t, NF.tema)).join('')}</select>
    <select data-nf="categoria">${opt('', 'Notícias e normativas', NF.categoria)}${opt('noticias', 'Só notícias', NF.categoria)}${opt('normativas', 'Só normativas', NF.categoria)}</select>
    <select data-f="uf" aria-label="UF">${opt('', 'Todas as UFs', S.f.uf)}${UFS.map(u => opt(u, u, S.f.uf)).join('')}</select>
    <label class="selo"><input type="checkbox" data-nf="oficial"${NF.oficial ? ' checked' : ''}> Só fontes oficiais</label>
    <button class="btn peq" data-acao="csv-noticias">Exportar CSV</button></div>
  <section class="card"><div class="cab"><h2>${nots.length} publicações</h2><small>${n24} nas últimas 24h · ordenadas por data · duplicidades removidas na coleta</small></div>
    ${lista(nots.slice(0, 300), itemNot, vazioColeta('Nenhuma publicação no filtro atual.'))}</section>`;
};

VIEWS.bases = () => {
  const porReg = Object.entries(REGIAO).map(([r, ufs]) => [r, S.d.bases.filter(b => ufs.includes(b.uf))]);
  return `<div class="grade-kpi">${Object.entries(SIT_BASE).map(([k, v]) => kpi(v, S.d.bases.filter(b => b.situacao === k && b.tipo !== 'sede').length, '', k === 'funcionamento' ? 'verde' : '')).join('')}</div>
  <div class="duas"><section class="card"><div class="cab"><h2>Mapa das bases</h2></div>${camadasCtl()}${mapa('mapa-bases')}${legendaMapa}
    <p class="meta">Segundo o Ministério da Saúde, o plano prevê nove bases regionais nas cinco macrorregiões, além da sede em Brasília. Situações verificadas em 08/12/2026; podem ter mudado.</p></section>
  <section class="card"><h2>Por região</h2>${porReg.map(([r, l]) => `<h3>${esc(r)}</h3>${lista(l, b => `<li><span class="ponto" style="background:${corBase[b.situacao]};border:2px solid #0b1f3a"></span><div class="corpo"><a class="tit" href="#base-${esc(b.id)}">${esc(b.nome)}</a><div class="meta"><span>${esc(b.cidade)}/${esc(b.uf)}</span><span class="selo">${esc(SIT_BASE[b.situacao])}</span>${b.data_inauguracao ? `<span>${esc(b.data_inauguracao)}</span>` : ''}</div></div></li>`, 'Nenhuma base registrada.')}`).join('')}</section></div>`;
};
VIEWS.bases.depois = () => desenharMapaPainel('mapa-bases', S.d.ocorrencias.filter(o => o.situacao !== 'encerrada'));

function detalheBase(id) {
  const b = S.d.bases.find(x => x.id === id); if (!b) return '<p>Base não encontrada.</p>';
  const nots = S.d.noticias.filter(n => (n.temas || []).includes('Bases regionais') && ((n.ufs || []).includes(b.uf) || n.titulo.includes(b.cidade)));
  const ops = S.d.operacoes.filter(o => o.uf === b.uf);
  const ficha = [['Localização', `${esc(b.cidade)}/${esc(b.uf)}`], ['Endereço / sede física', nd(b.local)], ['Data de inauguração', nd(b.data_inauguracao)],
    ['Previsão de início da operação', b.situacao === 'prevista' ? 'Até dez/2026, segundo o MS (17/11/2026)' : ND], ['Situação atual', esc(SIT_BASE[b.situacao])],
    ['Área de abrangência', nd(b.abrangencia)], ['Estados e municípios contemplados', nd(b.abrangencia)], ['Estrutura física', ND], ['Capacidade operacional', ND],
    ['Equipes disponíveis', ND], ['Equipamentos', ND], ['Recursos logísticos', ND], ['Investimentos', ND], ['Parcerias', ND],
    ['Participação da AgSUS', /AgSUS/.test(b.observacoes || '') ? 'Implantação em conjunto com a AgSUS, segundo divulgação' : ND]]
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('');
  return `<a class="btn peq voltar" href="#bases">← Bases regionais</a><h1>${esc(b.nome)}</h1><p>${esc(b.observacoes || '')}</p><dl class="ficha">${ficha}</dl>
  <div class="tres"><section class="card"><h2>Documentos e fontes</h2>${lista(b.fontes || [], f => `<li><div class="corpo"><a class="tit" href="${esc(urlSegura(f.url))}" target="_blank" rel="noopener">${esc(f.titulo)}</a></div></li>`, 'Sem fontes.')}</section>
  <section class="card"><h2>Operações na UF</h2>${lista(ops, itemOp, 'Nenhuma operação registrada na UF.')}</section>
  <section class="card"><h2>Notícias relacionadas</h2>${lista(nots.slice(0, 8), itemNot, vazioColeta('Nenhuma notícia recente.'))}</section></div>`;
}

function itemOp(o) {
  return `<li><span class="ponto" style="background:${['andamento', 'mobilizacao_confirmada'].includes(o.situacao) ? 'var(--vermelho)' : 'var(--azul)'}"></span><div class="corpo"><a class="tit" href="#operacao-${esc(o.id)}">${esc(o.nome)}</a>
  <div class="meta"><span class="selo">${esc(SIT_OP[o.situacao])}</span><span>${esc(o.uf || '')}</span><span>${esc(TIPO[o.tipo_emergencia] || o.tipo_emergencia || '')}</span><span>início: ${esc(o.inicio || 'n/d')}</span></div></div></li>`;
}
const OF = { ano: '', uf: '', tipo: '', sit: '' };
VIEWS.operacoes = () => {
  const anos = [...new Set(S.d.operacoes.map(o => String(o.inicio || '').slice(0, 4)).filter(Boolean))].sort().reverse();
  const ops = S.d.operacoes.filter(o => (!OF.ano || String(o.inicio).startsWith(OF.ano)) && (!OF.uf || o.uf === OF.uf) && (!OF.tipo || o.tipo_emergencia === OF.tipo) && (!OF.sit || o.situacao === OF.sit))
    .sort((a, b) => String(b.inicio).localeCompare(String(a.inicio)));
  return `<div class="grade-kpi">${Object.entries(SIT_OP).map(([k, v]) => kpi(v, S.d.operacoes.filter(o => o.situacao === k).length)).join('')}</div>
  <div class="filtros"><select data-of="ano">${opt('', 'Todos os anos', OF.ano)}${anos.map(a => opt(a, a, OF.ano)).join('')}</select>
    <select data-of="uf">${opt('', 'Todas as UFs', OF.uf)}${UFS.map(u => opt(u, u, OF.uf)).join('')}</select>
    <select data-of="tipo">${opt('', 'Todos os tipos', OF.tipo)}${Object.entries(TIPO).map(([k, v]) => opt(k, v, OF.tipo)).join('')}</select>
    <select data-of="sit">${opt('', 'Todas as situações', OF.sit)}${Object.entries(SIT_OP).map(([k, v]) => opt(k, v, OF.sit)).join('')}</select>
    ${podeEditar() && !PREVIA ? '<button class="btn prim peq" data-acao="nova-operacao">Registrar operação</button>' : ''}</div>
  <div id="form-op"></div>
  <section class="card"><div class="cab"><h2>Operações e missões (${ops.length})</h2></div>${lista(ops, itemOp, 'Nenhuma operação no filtro.')}
  <p class="meta">Carga inicial com operações de 2026 divulgadas por fontes públicas. O histórico completo (mais de 170 missões desde 2011, segundo o MS) ainda não foi carregado; operações novas podem ser registradas pela equipe.</p></section>`;
};
function detalheOperacao(id) {
  const o = S.d.operacoes.find(x => x.id === id); if (!o) return '<p>Operação não encontrada.</p>';
  const nots = S.d.noticias.filter(n => (n.ufs || []).includes(o.uf) && (n.instituicoes || []).includes('FN-SUS'));
  const ficha = [['Localização', `${esc(o.uf || '')}${o.municipios?.length ? ' — ' + esc(o.municipios.join(', ')) : ''}`], ['Data de início', nd(o.inicio)], ['Data de encerramento', nd(o.fim)],
    ['Situação', esc(SIT_OP[o.situacao])], ['Tipo de emergência', nd(TIPO[o.tipo_emergencia])], ['Motivo do acionamento', nd(o.contexto)],
    ['Equipes mobilizadas (profissionais)', nd(fmtN(o.profissionais))], ['Categorias profissionais', ND], ['Equipamentos e recursos', ND], ['Apoio logístico', ND],
    ['Participação da AgSUS', nd(o.participacao_agsus)], ['Produção assistencial / usuários atendidos', nd(fmtN(o.atendimentos))], ['Investimentos', ND], ['Resultados e impactos', ND]]
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('');
  return `<a class="btn peq voltar" href="#operacoes">← Operações</a><h1>${esc(o.nome)}</h1><dl class="ficha">${ficha}</dl>
  <div class="duas"><section class="card"><h2>Relatórios, documentos e fontes</h2>${lista(o.fontes || [], f => `<li><div class="corpo"><a class="tit" href="${esc(urlSegura(f.url))}" target="_blank" rel="noopener">${esc(f.titulo)}</a></div></li>`, 'Sem fontes.')}</section>
  <section class="card"><h2>Notícias relacionadas</h2>${lista(nots.slice(0, 10), itemNot, vazioColeta('Nenhuma notícia recente.'))}</section></div>`;
}

// ---------- briefing ----------
function md(txt) {
  const linhas = esc(txt).split('\n'); let out = '', ul = false;
  const inline = s => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">link</a>').replace(/_(.+?)_/g, '<em>$1</em>');
  for (const l of linhas) {
    if (l.startsWith('- ')) { if (!ul) { out += '<ul>'; ul = true; } out += `<li>${inline(l.slice(2))}</li>`; continue; }
    if (ul) { out += '</ul>'; ul = false; }
    if (l.startsWith('# ')) out += `<h1>${inline(l.slice(2))}</h1>`; else if (l.startsWith('## ')) out += `<h2>${inline(l.slice(3))}</h2>`; else if (l.trim()) out += `<p>${inline(l)}</p>`;
  }
  return out + (ul ? '</ul>' : '');
}
let briefingSel = null;
const PROMPT_CLAUDE = (dados, foco) => `Atue como assessor(a) técnico(a) da Coordenação de Resposta Rápida e Emergência em Saúde, no apoio à gestão federal do SUS.
Com base EXCLUSIVAMENTE nos dados abaixo, coletados automaticamente pelo SITUA FN-SUS, redija ${foco} em linguagem técnica, objetiva e institucional.
Regras: não invente dados, números, bases ou responsabilidades; escreva "Informação não disponível" quando faltar dado; diferencie acionamento confirmado de potencial demanda; trate itens marcados como automáticos como análise de apoio a verificar; registre divergências entre fontes; termine listando as fontes e datas de referência.

---
${dados}`;
VIEWS.briefing = () => {
  const brs = S.d.briefings, b = brs.find(x => x.data === briefingSel) || brs[0];
  if (!b) return `${faixaPrevia()}<section class="card briefing"><h1>Briefing diário</h1><p>${PREVIA ? 'O briefing é gerado automaticamente às 7h (horário de Brasília), por regras e sem IA, depois que a coleta estiver conectada.' : 'O primeiro briefing será gerado às 7h, depois da primeira coleta diária.'}</p>
    <p class="meta">Para um texto corrido e analítico, use “Preparar para o Claude”: o app monta o pedido com os dados do dia e você cola numa conversa com o Claude.</p></section>`;
  return `<div class="filtros"><select data-acao-change="briefing-data" aria-label="Data do briefing">${brs.map(x => opt(x.data, fmtData(x.data + 'T12:00:00', false) + (x.origem === 'editado' ? ' (editado)' : ''), b.data)).join('')}</select>
    <button class="btn" data-acao="copiar-briefing">Copiar texto</button><button class="btn prim" data-acao="claude-briefing">Preparar para o Claude</button>
    <button class="btn" data-acao="baixar-briefing">Baixar (.md)</button><button class="btn" data-acao="imprimir">Imprimir / PDF</button>
    ${podeEditar() ? '<button class="btn" data-acao="editar-briefing">Editar</button>' : ''}</div>
  <section class="card briefing" id="briefing-corpo">${md(b.texto)}</section>`;
};

// ---------- indicadores ----------
VIEWS.indicadores = () => {
  const seed = S.d.seed?.missoes_por_ano;
  let porAno = S.d.indicadores.filter(i => /^missoes-\d{4}$/.test(i.id)).sort((a, b) => a.id.localeCompare(b.id));
  if (!porAno.length && seed) porAno = seed.dados.map(x => ({ id: 'missoes-' + x.ano, referencia: String(x.ano), valor: x.missoes }));
  const max = Math.max(1, ...porAno.map(i => i.valor || 0));
  const ops = S.d.operacoes, porUF = {};
  ops.forEach(o => { if (o.uf) porUF[o.uf] = (porUF[o.uf] || 0) + 1; });
  const outros = S.d.indicadores.filter(i => !/^missoes-\d{4}$/.test(i.id));
  return `<p class="meta">Números oficiais divulgados, cada um com sua fonte e data de referência. <b>População beneficiada ou afetada</b> é diferente de <b>usuários efetivamente atendidos</b>.</p>
  <div class="grade-kpi">${outros.map(i => kpi(i.nome, indTxt(i), `${refInd(i)}${i.divergencia ? `<br><b>Atenção:</b> ${esc(i.divergencia)}` : ''}`)).join('')}</div>
  <div class="duas"><section class="card"><div class="cab"><h2>Missões por ano</h2>${seed ? `<a href="${esc(urlSegura(seed.fonte_url))}" target="_blank" rel="noopener">fonte</a>` : ''}</div>
    <div class="barras">${porAno.map(i => `<div class="bar"><span>${esc(i.referencia)}</span><div class="trilho"><div class="preenche" style="width:${(i.valor || 0) / max * 100}%"></div></div><span class="n">${i.valor == null ? 'n/d' : fmtN(i.valor)}</span></div>`).join('') || '<p class="vazio">Sem dados.</p>'}</div>
    ${seed?.nota ? `<p class="meta">${esc(seed.nota)}</p>` : ''}</section>
  <section class="card"><div class="cab"><h2>Operações registradas por UF</h2><button class="btn peq" data-acao="csv-indicadores">Exportar CSV</button></div>
    <div class="barras">${Object.entries(porUF).sort((a, b) => b[1] - a[1]).map(([u, v]) => `<div class="bar"><span>${esc(u)}</span><div class="trilho"><div class="preenche" style="width:${v / Math.max(...Object.values(porUF)) * 100}%"></div></div><span class="n">${v}</span></div>`).join('') || '<p class="vazio">Sem operações.</p>'}</div>
    <p class="meta">Tempo de resposta, duração média, consultas, procedimentos e investimentos: Informação não disponível em fonte pública consolidada. Podem ser cadastrados quando houver dados oficiais.</p></section></div>`;
};

// ---------- institucional ----------
VIEWS.institucional = () => `
  <div class="duas"><section class="card"><h2>Força Nacional do SUS</h2>
    <p>Programa do Ministério da Saúde que responde a situações emergenciais que afetam a saúde da população e <b>extrapolam a capacidade de resposta</b> das direções estadual, distrital e municipal do SUS. Hoje é uma Diretoria da Secretaria de Atenção Especializada à Saúde (SAES/MS).</p>
    <h3>Quem aciona</h3><p>Pode ser convocada pelo(a) ministro(a) da Saúde, por estados e municípios, para ações humanitárias e para resposta internacional coordenada, em situações de emergência e calamidade pública ou quando há esgotamento da resposta local.</p>
    <h3>Equipes</h3><p>Médicos, enfermeiros, psicólogos, farmacêuticos, assistentes sociais, nutricionistas, técnicos de enfermagem e outros profissionais, além de apoio logístico, selecionados conforme cada missão.</p>
    <h3>Fluxo simplificado de acionamento</h3><div class="fluxo"><div class="no"><b>1. Solicitação</b>Estado, município ou o próprio MS identifica emergência que excede a capacidade local.</div><div class="no ms"><b>2. Avaliação e decisão</b>Ministério da Saúde / Diretoria da FN-SUS avalia e decide a mobilização.</div><div class="no"><b>3. Missão</b>Equipes, insumos e logística enviados; bases regionais encurtam a chegada para até 12h.</div></div>
    <p class="meta">Fontes: <a href="https://www.gov.br/saude/pt-br/composicao/saes/fn-sus" target="_blank" rel="noopener">página da FN-SUS</a> e <a href="https://www.gov.br/saude/pt-br/composicao/saes/fn-sus/faq" target="_blank" rel="noopener">perguntas frequentes</a> (gov.br/saude). Critérios e fluxos detalhados: consultar normativas vigentes.</p></section>
  <section class="card"><h2>Linha do tempo</h2><ul class="cronologia">
    <li><b>17/11/2011</b><span>Decreto nº 7.616 dispõe sobre a declaração de Emergência em Saúde Pública de Importância Nacional (ESPIN) e institui a FN-SUS.</span></li>
    <li><b>Desde 2023</b><span>Processo de reorganização e fortalecimento operacional (MS). Missões: 14 em 2023, 19 em 2024 e 45 em 2025.</span></li>
    <li><b>30/06/2026</b><span>MS anuncia expansão com bases regionais e resposta a emergências em até 12 horas.</span></li>
    <li><b>Jun–nov/2026</b><span>Bases em Porto Alegre, Salvador, Rio de Janeiro, Manaus, Porto Velho (22/10) e Campo Grande (25/11).</span></li>
    <li><b>17/11/2026</b><span>15 anos: mais de 170 missões, 80 mil atendimentos diretos, cerca de 3 mil voluntários e mais de 10 milhões de pessoas beneficiadas (MS).</span></li>
    <li><b>Até dez/2026</b><span>Previstas as bases de Fortaleza, Recife e Belém, totalizando nove regionais.</span></li></ul>
    <p class="meta">Fontes nas fichas das bases e na aba Indicadores.</p></section></div>
  <div class="duas"><section class="card"><h2>AgSUS — Agência Brasileira de Apoio à Gestão do SUS</h2>
    <p>Serviço social autônomo, pessoa jurídica de direito privado sem fins lucrativos, de interesse coletivo e utilidade pública. Base legal: Lei nº 13.958/2019 (alterada pela Lei nº 14.621/2023) e Decreto nº 11.790/2023. Atua por meio de <b>contrato de gestão</b> firmado com o Ministério da Saúde (Contrato de Gestão nº 2/2024, aprovado pela Resolução do Conselho Deliberativo nº 16, de 08/10/2024).</p>
    <h3>Na FN-SUS</h3><p>O Ministério da Saúde, <b>em conjunto com a AgSUS</b>, conduz a estratégia de regionalização da FN-SUS e a implantação das nove bases regionais, segundo divulgação de novembro de 2026.</p>
    <p class="meta">Contratos, planos de trabalho, metas pactuadas, investimentos e responsabilidades operacionais detalhadas: Informação não disponível nesta versão. Cadastre os documentos oficiais para que entrem nos painéis.</p>
    <p class="meta">Fontes: <a href="https://www.camara.leg.br/legin/fed/decret/2023/decreto-11790-20-novembro-2023-794962-norma-pe.html" target="_blank" rel="noopener">Decreto 11.790/2023</a> · <a href="https://agenciasus.org.br" target="_blank" rel="noopener">agenciasus.org.br</a> · <a href="https://correiodoestado.com.br/cidades/2026/11/21/base-regional-centro-oeste-sus.html" target="_blank" rel="noopener">Correio do Estado, 21/11/2026</a></p></section>
  <section class="card"><h2>Governança (visão geral)</h2><div class="fluxo">
    <div class="no ms"><b>Ministério da Saúde</b>Coordena a política; a SAES abriga a Diretoria da FN-SUS; firma o contrato de gestão com a AgSUS.</div>
    <div class="no"><b>FN-SUS</b>Decide e coordena a resposta assistencial às emergências e as missões.</div>
    <div class="no"><b>AgSUS</b>Executa ações pactuadas no contrato de gestão, incluindo apoio à implantação das bases regionais.</div></div>
    <p class="meta">Visão simplificada a partir de fontes públicas. A divisão formal de responsabilidades deve seguir os instrumentos normativos e contratuais vigentes; nada aqui tem caráter oficial.</p>
    <h3>Acompanhamento de ações conjuntas</h3>${lista(S.d.noticias.filter(n => (n.instituicoes || []).includes('AgSUS') && (n.instituicoes || []).includes('FN-SUS')).slice(0, 6), itemNot, vazioColeta('Nenhuma publicação recente citando as duas instituições.'))}</section></div>`;

// ---------- configurações ----------
VIEWS.config = () => {
  const c = S.d.config, dis = eAdmin() && !PREVIA ? '' : ' disabled';
  const sel = (k, ops) => `<select data-cfg="${k}"${dis}>${ops.map(([v, r]) => opt(v, r, c[k])).join('')}</select>`;
  const freq = [['1h', 'A cada 1 hora'], ['3h', 'A cada 3 horas'], ['6h', 'A cada 6 horas'], ['12h', 'A cada 12 horas'], ['desligado', 'Desligado']];
  const tog = (k, rot, bloq) => `<label class="selo"><input type="checkbox" data-cfg="${k}"${c[k] ? ' checked' : ''}${bloq ? ' disabled' : dis}> ${rot}</label>`;
  const statusSelo = s => `<span class="selo${s === 'erro' ? ' crit-vermelho' : s === 'ok' || s === 'sem_novidade' ? ' of' : ''}">${{ ok: 'ok', sem_novidade: 'ok (sem novidade)', erro: 'indisponível', nunca: 'aguardando' }[s] || s}</span>`;
  return `${faixaPrevia()}<div class="duas"><section class="card"><h2>Economia de créditos</h2>
    <p>A coleta, a classificação, a remoção de duplicidades, os indicadores, as notificações e o briefing das 7h funcionam <b>por regras, sem IA</b>. Custo previsto: <b>R$ 0</b> (GitHub Actions em repositório público e Supabase gratuito).</p>
    <div class="form-linha"><label>Alertas do INMET${sel('freq_alertas', freq)}</label><label>Notícias${sel('freq_noticias', freq)}</label><label>Normativas${sel('freq_normativas', [['1d', 'Diariamente'], ['desligado', 'Desligado']])}</label></div>
    <div class="form-linha">${tog('briefing_regras', 'Briefing automático às 7h (sem IA)')}${tog('ia_briefing', 'Briefing redigido por IA (exige API, não configurada)', true)}${tog('ia_assistente', 'Assistente virtual por IA (exige API, não configurada)', true)}</div>
    <p class="meta">Textos analíticos: use os botões “Preparar para o Claude” (briefing e ocorrências). Eles copiam os dados com as instruções para você colar numa conversa com o Claude, usando o seu plano atual, só quando quiser. Se um dia ativar a API (modelo Haiku), o briefing diário custaria cerca de US$ 0,15 por mês.</p>
    <p><button class="btn prim" data-acao="atualizar-agora"${PREVIA ? ' disabled' : ''}>Atualizar agora (sem IA)</button> <span class="meta">Dispara a coleta; os dados aparecem em 1 a 3 minutos. Limite: uma vez a cada 10 minutos.</span></p></section>
  <section class="card"><h2>Histórico de coletas</h2>${S.d.log.length ? `<div class="scroll"><table><thead><tr><th>Início</th><th>Modo</th><th>Origem</th><th>Novos</th><th>Ignorados</th><th>Erros</th></tr></thead><tbody>${S.d.log.map(l => `<tr><td>${esc(fmtData(l.inicio))}</td><td>${esc(l.modo)}</td><td>${esc(l.origem)}</td><td class="n">${l.novos ?? ''}</td><td class="n">${l.ignorados ?? ''}</td><td class="n">${(l.erros || []).length}</td></tr>`).join('')}</tbody></table></div>` : `<p class="vazio">${vazioColeta('Nenhuma coleta registrada ainda.')}</p>`}</section></div>
  <section class="card"><h2>Fontes monitoradas</h2>${S.d.fontes.length ? `<div class="scroll"><table><thead><tr><th>Fonte</th><th>Categoria</th><th>Situação</th><th>Último sucesso</th><th>Itens na última</th><th>Erro</th>${eAdmin() ? '<th>Ativa</th>' : ''}</tr></thead><tbody>
    ${S.d.fontes.map(f => `<tr><td>${esc(f.nome)}${f.oficial ? ' <span class="selo of">oficial</span>' : ''}</td><td>${esc(f.categoria)}</td><td>${statusSelo(f.status)}</td><td>${esc(fmtData(f.ultimo_sucesso) || '—')}</td><td class="n">${f.itens_ultima ?? '—'}</td><td>${esc((f.ultimo_erro || '').slice(0, 90))}</td>${eAdmin() ? `<td><input type="checkbox" data-fonte="${esc(f.id)}"${f.ativa ? ' checked' : ''} aria-label="Fonte ativa"></td>` : ''}</tr>`).join('')}</tbody></table></div>` : `<p class="vazio">${vazioColeta('As fontes aparecem após a primeira coleta.')}</p>`}
    <p class="meta">INMET (avisos oficiais), buscas temáticas no Google Notícias (priorizando gov.br e veículos reconhecidos) e Agência Brasil. Integração direta com o DOU (INLABS) exige cadastro e pode ser adicionada depois.</p></section>
  ${eAdmin() && !PREVIA ? `<section class="card"><h2>Pessoas com acesso</h2><p class="meta">Convide pelo painel do Supabase (Authentication → Add user). Quem entra começa como “leitura”.</p><div class="scroll"><table><thead><tr><th>E-mail</th><th>Perfil</th></tr></thead><tbody>${S.d.perfis.map(p => `<tr><td>${esc(p.email)}</td><td><select data-perfil="${esc(p.user_id)}"${p.user_id === S.user?.id ? ' disabled' : ''}>${opt('admin', 'Administração', p.papel)}${opt('equipe', 'Equipe (edita)', p.papel)}${opt('leitura', 'Leitura', p.papel)}</select></td></tr>`).join('')}</tbody></table></div></section>` : ''}
  <section class="card"><h2>Sobre</h2><p>O SITUA FN-SUS é uma <b>ferramenta de apoio à gestão e ao monitoramento</b>, sem caráter oficial até autorização institucional. Usa apenas dados públicos e agregados. Não inclua dados pessoais nem informações internas restritas sem validação da área de TI e segurança da informação do MS (LGPD).</p><p class="meta">Mapa das UFs: @svg-maps/brazil (CC BY 4.0).</p></section>`;
};

// ================= SHELL, ROTAS E EVENTOS =================
const ICONE = {
  painel: 'M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-10h8V3h-8z', alertas: 'M12 2 1 21h22L12 2zm0 6v6m0 3v.5', radar: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 12l6-6M12 7a5 5 0 1 0 5 5',
  noticias: 'M4 5h13v14H6a2 2 0 0 1-2-2zm13 3h3v9a2 2 0 0 1-2 2M7 9h7M7 13h7', bases: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  operacoes: 'M12 4v16M4 12h16M7 7l10 10M17 7 7 17', briefing: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3', indicadores: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  institucional: 'M3 10 12 4l9 6M5 10v9m14-9v9M9 10v9m6-9v9M3 21h18', config: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8-3 2-1-2-4-2 .5-1.5-1L16 3h-4l-.5 2.5-1.5 1L8 6 6 10l2 1v2l-2 1 2 4 2-.5 1.5 1L12 21h4l.5-2.5 1.5-1 2 .5 2-4-2-1z'
};
const MENU = [['painel', 'Painel estratégico'], ['alertas', 'Central de alertas'], ['radar', 'Radar de riscos'], ['noticias', 'Notícias e atualizações'],
  ['bases', 'Bases regionais'], ['operacoes', 'Operações e missões'], ['briefing', 'Briefing diário'], ['indicadores', 'Indicadores'], ['institucional', 'FN-SUS e AgSUS'], ['sep'], ['config', 'Configurações']];
const TITULO = Object.fromEntries(MENU.filter(m => m[1]));
const ico = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONE[k]}"/></svg>`;
function rota() {
  const h = (location.hash || '#painel').slice(1);
  const m = h.match(/^(ocorrencia|base|operacao)-(.+)$/);
  return m ? { v: m[1], id: m[1] === 'ocorrencia' ? Number(m[2]) : m[2], menu: { ocorrencia: 'alertas', base: 'bases', operacao: 'operacoes' }[m[1]] } : { v: VIEWS[h] ? h : 'painel', menu: VIEWS[h] ? h : 'painel' };
}
function shell() {
  $('#raiz').innerHTML = `<div class="app"><aside class="lateral${S.menuRecolhido ? ' recolhida' : ''}" id="lateral">
    <a class="marca" href="#painel"><svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="9" fill="#1351b4"/><path d="M18 7v22M7 18h22" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="18" cy="18" r="13" fill="none" stroke="#8fc1ff" stroke-width="1.5"/></svg>
      <span><b>SITUA FN-SUS</b><small>Inteligência situacional e resposta rápida</small></span></a>
    <nav>${MENU.map(m => m[0] === 'sep' ? '<div class="sep"></div>' : `<a href="#${m[0]}" data-menu="${m[0]}" title="${esc(m[1])}">${ico(m[0])}<span class="rot">${esc(m[1])}</span></a>`).join('')}</nav>
    <button class="recolher" data-acao="recolher"><span aria-hidden="true">⟨⟩</span> <span class="rot">Recolher menu</span></button>
    <div class="rodape"><span class="rot">Ferramenta de apoio à gestão. Não é canal oficial do MS.</span></div></aside>
  <main><header class="topo"><button class="menu-movel" data-acao="menu-movel" aria-label="Abrir menu">☰</button><div class="titulo"><h1 id="titulo-view"></h1><small id="sub-view"></small></div>
    <div class="acoes"><button class="btn peq" data-acao="recarregar" title="Lê o banco de novo; não usa IA">↻ Atualizar tela</button>
    <button class="btn peq" data-acao="tema" aria-label="Alternar modo claro/escuro">◐</button>${PREVIA ? '' : '<button class="btn peq" data-acao="sair">Sair</button>'}</div></header>
  <div class="conteudo" id="conteudo"></div></main></div>`;
}
async function render() {
  if (!$('#conteudo')) shell();
  const r = rota();
  document.querySelectorAll('[data-menu]').forEach(a => a.classList.toggle('ativo', a.dataset.menu === r.menu));
  $('#lateral').classList.remove('aberta');
  $('#titulo-view').textContent = r.v === 'ocorrencia' ? 'Ocorrência' : r.v === 'base' ? 'Base regional' : r.v === 'operacao' ? 'Operação' : TITULO[r.v];
  const ult = S.d.log.find(l => l.fim);
  $('#sub-view').textContent = (ult ? `Última coleta: ${fmtData(ult.fim)}` : PREVIA ? 'Modo prévia' : 'Aguardando a primeira coleta') + ` · tela atualizada às ${S.carregadoEm?.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) || '—'}`;
  const c = $('#conteudo');
  try {
    if (r.v === 'ocorrencia') { c.innerHTML = '<p class="vazio">Carregando…</p>'; c.innerHTML = await detalheOcorrencia(r.id); }
    else if (r.v === 'base') c.innerHTML = detalheBase(r.id);
    else if (r.v === 'operacao') c.innerHTML = detalheOperacao(r.id);
    else { c.innerHTML = VIEWS[r.v](); VIEWS[r.v].depois?.(); }
  } catch (e) { console.error(e); c.innerHTML = `<div class="aviso-faixa">Não foi possível montar esta tela: ${esc(e.message)}</div>`; }
}

function onFiltro(el) {
  if (el.dataset.f) { S.f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; if (el.dataset.f === 'regiao') S.f.uf = ''; if (el.dataset.f === 'uf' && el.value) S.f.regiao = ''; }
  else if (el.dataset.nf) NF[el.dataset.nf] = el.type === 'checkbox' ? el.checked : el.value;
  else if (el.dataset.of) OF[el.dataset.of] = el.value;
  else return false;
  const foco = el.type === 'search' ? el.dataset.f || el.dataset.nf : null, pos = el.selectionStart;
  render().then(() => { if (foco) { const n = document.querySelector(`[data-f="${foco}"],[data-nf="${foco}"]`); n?.focus(); try { n.setSelectionRange(pos, pos); } catch { } } });
  return true;
}
let tBusca;
document.addEventListener('input', e => { if (e.target.type === 'search') { clearTimeout(tBusca); tBusca = setTimeout(() => onFiltro(e.target), 250); } });
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.type !== 'search' && onFiltro(el)) return;
  if (el.dataset.camada) { S.camadas[el.dataset.camada] = el.checked; if (el.dataset.camada === 'avisos' && el.checked) S.camadas.ocorrencias = false; if (el.dataset.camada === 'ocorrencias' && el.checked) S.camadas.avisos = false; try { localStorage.setItem('situa-camadas', JSON.stringify(S.camadas)); } catch { } render(); }
  if (el.dataset.acaoChange === 'briefing-data') { briefingSel = el.value; render(); }
  if (el.dataset.cfg) {
    const v = el.type === 'checkbox' ? el.checked : el.value;
    const { error } = await sb.from('config').update({ valor: v, atualizado_em: new Date().toISOString() }).eq('chave', el.dataset.cfg);
    if (error) toast('Erro ao salvar: ' + error.message); else { S.d.config[el.dataset.cfg] = v; toast('Configuração salva. Vale a partir da próxima coleta.'); }
  }
  if (el.dataset.fonte) { const { error } = await sb.from('fontes').update({ ativa: el.checked }).eq('id', el.dataset.fonte); toast(error ? 'Erro: ' + error.message : 'Fonte atualizada.'); }
  if (el.dataset.perfil) { const { error } = await sb.from('perfis').update({ papel: el.value }).eq('user_id', el.dataset.perfil); toast(error ? 'Erro: ' + error.message : 'Perfil atualizado.'); }
});

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-acao]'); if (!b) return;
  const a = b.dataset.acao, id = b.dataset.id;
  if (a === 'recolher') { S.menuRecolhido = !S.menuRecolhido; $('#lateral').classList.toggle('recolhida', S.menuRecolhido); try { localStorage.setItem('situa-menu', S.menuRecolhido ? '1' : '0'); } catch { } }
  if (a === 'menu-movel') $('#lateral').classList.toggle('aberta');
  if (a === 'tema') { const esc2 = document.documentElement.dataset.tema !== 'escuro'; document.documentElement.dataset.tema = esc2 ? 'escuro' : ''; try { localStorage.setItem('situa-tema', esc2 ? 'escuro' : 'claro'); } catch { } }
  if (a === 'recarregar') { b.disabled = true; try { await carregar(); await render(); toast('Tela atualizada com os dados do banco.'); } catch (er) { toast('Erro: ' + er.message); } b.disabled = false; }
  if (a === 'sair') { await sb.auth.signOut(); location.reload(); }
  if (a === 'limpar-filtros') { Object.assign(S.f, { regiao: '', uf: '', tipo: '', situacao: '', busca: '', favoritos: false }); render(); }
  if (a === 'ir-noticias') { e.preventDefault(); NF.inst = b.dataset.inst; location.hash = 'noticias'; }
  if (a === 'favorito') {
    const oid = Number(id), tem = S.d.favoritos.some(f => f.ocorrencia_id === oid);
    const { error } = tem ? await sb.from('favoritos').delete().eq('ocorrencia_id', oid) : await sb.from('favoritos').insert({ ocorrencia_id: oid });
    if (error) return toast('Erro: ' + error.message);
    S.d.favoritos = tem ? S.d.favoritos.filter(f => f.ocorrencia_id !== oid) : [...S.d.favoritos, { ocorrencia_id: oid, nota: '' }]; render();
  }
  if (a === 'salvar-nota') { const nota = $('#nota-fav').value; const { error } = await sb.from('favoritos').update({ nota }).eq('ocorrencia_id', Number(id)); if (!error) S.d.favoritos.find(f => f.ocorrencia_id === Number(id)).nota = nota; toast(error ? 'Erro: ' + error.message : 'Anotação salva.'); }
  if (a === 'salvar-ocorrencia') {
    const o = S.d.ocorrencias.find(x => x.id === Number(id)), sit = $('#ed-sit').value, crit = $('#ed-crit').value, obs = $('#ed-obs').value.trim();
    const mud = { situacao: sit, situacao_origem: 'manual', criticidade: crit, criticidade_origem: 'manual', observacoes: obs || null, atualizado_em: new Date().toISOString() };
    const { error } = await sb.from('ocorrencias').update(mud).eq('id', o.id);
    if (error) return toast('Erro: ' + error.message);
    const txt = `Classificação da equipe: ${SIT[sit]} · ${CRIT[crit]}${obs ? ' — ' + obs : ''}`;
    await sb.from('ocorrencia_eventos').insert({ ocorrencia_id: o.id, tipo: 'nota', texto: txt, autor: S.user?.email || 'equipe' });
    Object.assign(o, mud); toast('Salvo como classificação da equipe.'); render();
  }
  if (a === 'claude-ocorrencia') {
    const o = S.d.ocorrencias.find(x => x.id === Number(id)), nots = S.d.noticias.filter(n => n.ocorrencia_id === o.id);
    const dados = `OCORRÊNCIA: ${o.titulo}\nTipo: ${TIPO[o.tipo_emergencia] || o.tipo_emergencia}\nUFs: ${(o.ufs || []).join(', ')}\nCriticidade: ${CRIT[o.criticidade]} (${o.criticidade_origem === 'automatica' ? 'análise automática' : 'classificação da equipe'})\nSituação: ${SIT[o.situacao]} (${o.situacao_origem === 'automatica' ? 'sugestão automática' : 'registrada pela equipe'})\nNúmeros divulgados: ${Object.entries(o.numeros || {}).map(([k, v]) => `${NUM[k] || k}: ${v}`).join('; ') || 'não informados'}\nInício: ${fmtData(o.inicio)} · Última atualização: ${fmtData(o.atualizado_em)}\nObservações da equipe: ${o.observacoes || 'nenhuma'}\n\nPUBLICAÇÕES:\n${nots.map(n => `- ${n.titulo} (${n.veiculo}, ${fmtData(n.publicado_em)}) ${n.url}`).join('\n') || '- nenhuma carregada'}`;
    copiar(PROMPT_CLAUDE(dados, 'uma nota informativa curta sobre esta ocorrência'), 'Pedido copiado. Cole numa conversa com o Claude.');
  }
  const brAtual = () => S.d.briefings.find(x => x.data === briefingSel) || S.d.briefings[0];
  if (a === 'copiar-briefing') copiar(brAtual().texto, 'Briefing copiado.');
  if (a === 'claude-briefing') copiar(PROMPT_CLAUDE(brAtual().texto, 'um briefing executivo diário em texto corrido, com até uma página, priorizando o que demanda atenção da coordenação'), 'Pedido copiado. Cole numa conversa com o Claude.');
  if (a === 'baixar-briefing') baixar(`briefing-situa-${brAtual().data}.md`, brAtual().texto, 'text/markdown');
  if (a === 'imprimir') window.print();
  if (a === 'editar-briefing') {
    const br = brAtual(), box = $('#briefing-corpo');
    box.innerHTML = `<textarea id="br-txt" style="min-height:60vh">${esc(br.texto)}</textarea><p><button class="btn prim" data-acao="salvar-briefing">Salvar edição</button></p>`;
  }
  if (a === 'salvar-briefing') {
    const br = brAtual(), texto = $('#br-txt').value;
    const { error } = await sb.from('briefings').update({ texto, origem: 'editado' }).eq('data', br.data);
    if (error) return toast('Erro: ' + error.message);
    Object.assign(br, { texto, origem: 'editado' }); toast('Briefing salvo.'); render();
  }
  if (a === 'atualizar-agora') {
    b.disabled = true;
    const { data, error } = await sb.functions.invoke('disparar-coleta');
    toast(error ? 'Não foi possível disparar: ' + (error.context?.status === 429 ? 'já houve uma atualização recente.' : error.message) : (data?.mensagem || 'Coleta iniciada.'));
    setTimeout(() => { b.disabled = false; }, 15000);
  }
  if (a === 'nova-operacao') {
    $('#form-op').innerHTML = `<section class="card"><h2>Registrar operação</h2><p class="meta">Registre só operações com fonte oficial. Campos vazios aparecem como “Informação não disponível”.</p>
      <div class="form-linha"><label>Nome<input id="op-nome" required style="min-width:260px"></label><label>UF<select id="op-uf">${UFS.map(u => opt(u, u, '')).join('')}</select></label>
      <label>Tipo<select id="op-tipo">${Object.entries(TIPO).map(([k, v]) => opt(k, v, '')).join('')}</select></label><label>Situação<select id="op-sit">${Object.entries(SIT_OP).map(([k, v]) => opt(k, v, 'mobilizacao_confirmada')).join('')}</select></label>
      <label>Início<input id="op-ini" type="date"></label><label>Profissionais<input id="op-prof" type="number" min="0"></label></div>
      <div class="form-linha"><label style="flex:1">Contexto<textarea id="op-ctx"></textarea></label></div>
      <div class="form-linha"><label style="flex:1">Link da fonte oficial<input id="op-url" type="url" placeholder="https://www.gov.br/saude/..."></label><label style="flex:1">Título da fonte<input id="op-ft"></label></div>
      <button class="btn prim" data-acao="salvar-operacao">Salvar</button></section>`;
  }
  if (a === 'salvar-operacao') {
    const nome = $('#op-nome').value.trim(), url = $('#op-url').value.trim(); if (!nome || !/^https?:\/\//.test(url)) return toast('Informe nome e link da fonte.');
    const reg = { id: 'op-' + Date.now(), nome, uf: $('#op-uf').value, tipo_emergencia: $('#op-tipo').value, situacao: $('#op-sit').value, inicio: $('#op-ini').value || null,
      profissionais: $('#op-prof').value ? Number($('#op-prof').value) : null, contexto: $('#op-ctx').value.trim() || null, fontes: [{ titulo: $('#op-ft').value.trim() || url, url }] };
    const { error } = await sb.from('operacoes').insert(reg); if (error) return toast('Erro: ' + error.message);
    S.d.operacoes.push({ ...reg, municipios: [] }); toast('Operação registrada.'); render();
  }
  if (a === 'csv-ocorrencias') baixar('ocorrencias-situa.csv', csv(filtrarOc(S.d.ocorrencias), [['id', 'ID'], ['titulo', 'Título'], [o => TIPO[o.tipo_emergencia], 'Tipo'], ['ufs', 'UFs'], [o => CRIT[o.criticidade], 'Criticidade'], ['criticidade_origem', 'Origem criticidade'], [o => SIT[o.situacao], 'Situação'], ['situacao_origem', 'Origem situação'], [o => JSON.stringify(o.numeros || {}), 'Números divulgados'], ['inicio', 'Início'], ['atualizado_em', 'Atualização']]), 'text/csv');
  if (a === 'csv-noticias') baixar('noticias-situa.csv', csv(filtrarNot(S.d.noticias, NF), [['publicado_em', 'Publicação'], ['titulo', 'Título'], ['veiculo', 'Veículo'], ['url', 'Link'], ['instituicoes', 'Instituições'], ['ufs', 'UFs'], ['temas', 'Temas'], [n => n.oficial ? 'sim' : 'não', 'Fonte oficial']]), 'text/csv');
  if (a === 'csv-indicadores') baixar('indicadores-situa.csv', csv(S.d.indicadores, [['nome', 'Indicador'], ['valor', 'Valor'], ['unidade', 'Unidade'], ['referencia', 'Referência'], ['fonte_titulo', 'Fonte'], ['fonte_url', 'Link'], ['divergencia', 'Observação']]), 'text/csv');
});
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// ---------- login ----------
function telaLogin(modo = 'entrar', msg = '') {
  $('#raiz').innerHTML = `<div class="login"><form id="form-login" novalidate>
    <div style="display:flex;gap:10px;align-items:center"><svg width="40" height="40" viewBox="0 0 36 36"><rect width="36" height="36" rx="9" fill="#1351b4"/><path d="M18 7v22M7 18h22" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg><div><h1 style="font-size:22px">SITUA FN-SUS</h1><small class="meta">Acesso restrito</small></div></div>
    ${modo === 'nova' ? '<label class="meta" for="senha">Nova senha</label><input id="senha" type="password" autocomplete="new-password" minlength="8" required>'
      : `<label class="meta" for="email">E-mail</label><input id="email" type="email" autocomplete="username" required>
         ${modo === 'entrar' ? '<label class="meta" for="senha">Senha</label><input id="senha" type="password" autocomplete="current-password" required>' : ''}`}
    <div class="erro" id="erro-login">${esc(msg)}</div>
    <button class="btn prim" type="submit">${modo === 'entrar' ? 'Entrar' : modo === 'nova' ? 'Salvar nova senha' : 'Enviar link para redefinir'}</button>
    ${modo === 'entrar' ? '<a href="#" id="esqueci">Esqueci a senha</a>' : '<a href="#" id="voltar-login">Voltar</a>'}
    <p class="meta" style="font-size:12px">Ferramenta de apoio à gestão, sem caráter oficial.</p></form></div>`;
  $('#esqueci')?.addEventListener('click', ev => { ev.preventDefault(); telaLogin('reset'); });
  $('#voltar-login')?.addEventListener('click', ev => { ev.preventDefault(); telaLogin(); });
  $('#form-login').addEventListener('submit', async ev => {
    ev.preventDefault(); const err = $('#erro-login'); err.textContent = '';
    if (modo === 'entrar') { const { error } = await sb.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#senha').value }); if (error) err.textContent = 'E-mail ou senha inválidos.'; }
    else if (modo === 'reset') { const { error } = await sb.auth.resetPasswordForEmail($('#email').value.trim(), { redirectTo: location.origin + location.pathname }); err.textContent = error ? error.message : 'Se o e-mail tiver acesso, você receberá um link.'; }
    else { const { error } = await sb.auth.updateUser({ password: $('#senha').value }); if (error) err.textContent = error.message; else iniciar(); }
  });
}

async function iniciar() {
  try {
    if (!PREVIA) {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return telaLogin();
      S.user = session.user;
      const { data: papel } = await sb.rpc('papel_atual'); S.papel = papel;
      if (!papel) { $('#raiz').innerHTML = '<div class="login"><div class="card"><h1>Sem acesso</h1><p>Seu usuário ainda não tem perfil no SITUA. Peça acesso à administradora.</p><button class="btn" onclick="window.supabase && location.reload()">Tentar de novo</button></div></div>'; return; }
    }
    await carregar(); shell(); await render();
  } catch (e) { console.error(e); $('#raiz').innerHTML = `<div class="conteudo"><div class="aviso-faixa">Não foi possível carregar os dados: ${esc(e.message)}. Verifique a conexão e a configuração do Supabase.</div></div>`; }
}
if (!PREVIA) sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') telaLogin('nova'); else if (ev === 'SIGNED_IN' && !S.user) iniciar(); });
setInterval(async () => { if (document.visibilityState === 'visible' && S.carregadoEm && !document.querySelector('textarea:focus,input:focus')) { try { await carregar(); if (!/^#(ocorrencia|base|operacao)-/.test(location.hash)) render(); } catch { } } }, 5 * 60e3);
iniciar();
}
