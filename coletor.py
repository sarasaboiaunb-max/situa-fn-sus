"""SITUA FN-SUS — coletor automático. Nenhuma etapa usa IA.

Uso:  python -m collector.coletor alertas noticias      (de hora em hora)
      python -m collector.coletor normativas            (diário)
      python -m collector.coletor briefing              (7h)
Opções: --forcar (ignora a frequência configurada)  --origem manual
"""
import argparse
import re
import sys
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import feedparser
import requests

from . import config as C
from . import classify as K

UA = "SITUA-FN-SUS/1.0 (coletor de apoio a gestao; contato no repositorio)"
ORDEM_SIT = ["identificada", "monitoramento", "potencial_apoio_federal", "acionamento_avaliacao",
             "acionamento_confirmado", "operacao_andamento", "encerrada"]
FAMILIA = {"enchente": "chuvas", "deslizamento": "chuvas", "chuvas": "chuvas"}
ROTULO_NUM = {"obitos": "Óbitos", "feridos": "Feridos", "desabrigados": "Desabrigados", "desalojados": "Desalojados",
              "afetados": "Pessoas afetadas", "casos": "Casos", "municipios": "Municípios afetados"}


def agora() -> datetime:
    return datetime.now(timezone.utc)


def iso(d: datetime) -> str:
    return d.astimezone(timezone.utc).isoformat()


# ---------------- coleta HTTP com cache (ETag / Last-Modified) ----------------
def baixar(fonte: dict, sessao=requests) -> tuple[str, bytes | None]:
    h = {"User-Agent": UA}
    if fonte.get("etag"): h["If-None-Match"] = fonte["etag"]
    if fonte.get("last_modified"): h["If-Modified-Since"] = fonte["last_modified"]
    r = sessao.get(fonte["url"], headers=h, timeout=25)
    if r.status_code == 304:
        return "sem_novidade", None
    r.raise_for_status()
    fonte["_etag"], fonte["_lm"] = r.headers.get("ETag"), r.headers.get("Last-Modified")
    return "ok", r.content


def data_entry(e) -> datetime | None:
    for campo in ("published_parsed", "updated_parsed"):
        v = e.get(campo)
        if v:
            return datetime(*v[:6], tzinfo=timezone.utc)
    for campo in ("published", "updated"):
        if e.get(campo):
            try:
                return parsedate_to_datetime(e[campo])
            except (TypeError, ValueError):
                pass
    return None


# ---------------- INMET ----------------
def _data_br(s: str) -> datetime | None:
    s = (s or "").strip()
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%d/%m/%Y %H:%M", "%d/%m/%Y %H:%M:%S"):
        try:
            return datetime.strptime(s[:26], fmt).replace(tzinfo=timezone(timedelta(hours=-3)))
        except ValueError:
            continue
    return None


def severidade_inmet(txt: str) -> str:
    t = K.norm(txt)
    if "grande perigo" in t: return "vermelho"
    if "perigo potencial" in t: return "amarelo"
    if "perigo" in t: return "laranja"
    return "amarelo"


def parse_inmet(conteudo: bytes) -> list[dict]:
    feed = feedparser.parse(conteudo)
    avisos = []
    for e in feed.entries:
        desc = e.get("description", "") or e.get("summary", "")
        campos = {K.norm(k).strip(): K.limpar_html(v, 2000) for k, v in
                  re.findall(r"<th[^>]*>(.*?)</th>\s*<td[^>]*>(.*?)</td>", desc, flags=re.S | re.I)}
        titulo = K.limpar_html(e.get("title", ""), 300)
        evento = campos.get("evento") or re.sub(r"^aviso de\s*", "", titulo, flags=re.I) or "Aviso meteorológico"
        sev = severidade_inmet(campos.get("severidade", "") + " " + titulo)
        area = campos.get("area") or campos.get("areas") or ""
        texto_area = area + " " + K.limpar_html(desc, 4000)
        status = K.norm(campos.get("status", ""))
        if "cancel" in status:
            continue
        avisos.append(dict(
            id=str(e.get("id") or e.get("link") or titulo)[:300], evento=evento[:200], severidade=sev,
            inicio=_data_br(campos.get("inicio", "")), fim=_data_br(campos.get("fim", "")),
            ufs=K.ufs_area_inmet(texto_area), area=area[:1500],
            descricao=(campos.get("descricao") or K.limpar_html(desc, 800))[:1500],
            link=e.get("link"), publicado_em=data_entry(e)))
    return avisos


def coletar_alertas(db, fontes: list[dict], log: dict, sessao=requests):
    for f in [x for x in fontes if x["categoria"] == "alertas" and x.get("ativa", True)]:
        try:
            status, conteudo = baixar(f, sessao)
            if status == "sem_novidade":
                marcar_fonte(db, f, "sem_novidade", 0)
                continue
            avisos = parse_inmet(conteudo)
            if avisos:
                db.upsert("avisos_meteo", [{**a, "inicio": a["inicio"] and iso(a["inicio"]),
                                            "fim": a["fim"] and iso(a["fim"]),
                                            "publicado_em": a["publicado_em"] and iso(a["publicado_em"])}
                                           for a in avisos], "id")
            log["atualizados"] += len(avisos)
            marcar_fonte(db, f, "ok", len(avisos))
        except Exception as ex:  # fonte indisponível não derruba a coleta
            registrar_erro(db, f, ex, log)


# ---------------- notícias ----------------
def coletar_noticias(db, fontes: list[dict], categoria: str, log: dict, sessao=requests):
    for f in [x for x in fontes if x["categoria"] == categoria and x.get("ativa", True)]:
        try:
            status, conteudo = baixar(f, sessao)
            if status == "sem_novidade":
                marcar_fonte(db, f, "sem_novidade", 0)
                continue
            feed = feedparser.parse(conteudo)
            novos = processar_entradas(db, f, feed.entries, categoria, log)
            marcar_fonte(db, f, "ok", novos)
        except Exception as ex:
            registrar_erro(db, f, ex, log)


def processar_entradas(db, fonte: dict, entradas, categoria: str, log: dict) -> int:
    candidatos = []
    for e in entradas:
        link = e.get("link")
        if not link:
            continue
        src = e.get("source") or {}
        veiculo = src.get("title") or fonte["nome"]
        titulo = K.titulo_limpo(K.limpar_html(e.get("title", ""), 400), src.get("title"))
        resumo = K.limpar_html(e.get("summary", ""), 600)
        if resumo.startswith(titulo[:40]):
            resumo = ""  # o Google Notícias repete o título no resumo
        url_ref = src.get("href") or link
        c = K.classificar(titulo, resumo, url_ref if K.dominio_oficial(url_ref) else link, fonte)
        if fonte.get("filtro", "relevantes") == "relevantes" and not K.relevante(c):
            log["ignorados"] += 1
            continue
        candidatos.append((e, link, titulo, resumo, veiculo, c))
    if not candidatos:
        return 0
    # duplicidades: por URL canônica e por título normalizado (mesma matéria em veículos diferentes)
    hu = [K.hash_url(x[1]) for x in candidatos]
    ht = [K.hash_titulo(x[2]) for x in candidatos]
    existentes = db.select("noticias", {"url_hash": f"in.({','.join(hu)})"}, "url_hash")
    existentes += db.select("noticias", {"titulo_hash": f"in.({','.join(ht)})"}, "titulo_hash")
    vistos = {r.get("url_hash") for r in existentes} | {r.get("titulo_hash") for r in existentes}
    novos = 0
    for (e, link, titulo, resumo, veiculo, c), h_url, h_tit in zip(candidatos, hu, ht):
        if h_url in vistos or h_tit in vistos:
            log["ignorados"] += 1
            continue
        vistos |= {h_url, h_tit}
        pub = data_entry(e)
        linha = dict(url=link, url_hash=h_url, titulo=titulo, titulo_hash=h_tit, veiculo=veiculo, fonte_id=fonte["id"],
                     publicado_em=pub and iso(pub), resumo=resumo or None, categoria=categoria,
                     temas=c["temas"], instituicoes=c["instituicoes"], tipos_emergencia=c["tipos_emergencia"],
                     ufs=c["ufs"], numeros=c["numeros"], relevancia=c["relevancia"], oficial=c["oficial"])
        noticia = db.insert("noticias", linha)[0]
        novos += 1
        log["novos"] += 1
        oc_id = vincular_ocorrencia(db, noticia, c, pub or agora())
        if oc_id:
            db.update("noticias", {"id": f"eq.{noticia['id']}"}, {"ocorrencia_id": oc_id})
    return novos


# ---------------- ocorrências (cadastro centralizado, sem duplicar) ----------------
def vincular_ocorrencia(db, noticia: dict, c: dict, quando: datetime) -> int | None:
    principais = [t for t in c["tipos_emergencia"] if t not in C.TIPOS_QUALIFICADORES]
    if not principais or not c["ufs"]:
        return None
    tipo = principais[0]
    familia = FAMILIA.get(tipo, tipo)
    abertas = db.select("ocorrencias", {"atualizado_em": f"gte.{iso(agora() - timedelta(days=10))}",
                                        "situacao": "neq.encerrada"})
    alvo = next((o for o in abertas if FAMILIA.get(o["tipo_emergencia"], o["tipo_emergencia"]) == familia
                 and set(o["ufs"]) & set(c["ufs"])), None)
    crit = K.criticidade(c["numeros"], c["calamidade"], c["decreto_emergencia"], c["tipos_emergencia"])
    sit, nota_sit = situacao_sugerida(c)
    if alvo is None:
        nova = db.insert("ocorrencias", dict(
            titulo=f"{C.ROTULO_TIPO.get(tipo, tipo)} — {', '.join(c['ufs'])}", tipo_emergencia=tipo, ufs=c["ufs"],
            criticidade=crit, situacao=sit, numeros=c["numeros"], resumo=noticia["titulo"], inicio=iso(quando),
            atualizado_em=iso(agora()), qtd_noticias=1, menciona_fnsus=c["menciona_fnsus"],
            menciona_agsus=c["menciona_agsus"]))[0]
        eventos = [dict(ocorrencia_id=nova["id"], quando=iso(quando), tipo="criada",
                        texto=f"Ocorrência identificada automaticamente a partir de: {noticia['titulo']}", url=noticia["url"])]
        if nota_sit:
            eventos.append(dict(ocorrencia_id=nova["id"], tipo="situacao", texto=nota_sit, url=noticia["url"]))
        db.insert("ocorrencia_eventos", eventos)
        return nova["id"]

    mudancas, eventos = {}, [dict(ocorrencia_id=alvo["id"], quando=iso(quando), tipo="noticia",
                                  texto=noticia["titulo"], url=noticia["url"])]
    nums = dict(alvo.get("numeros") or {})
    alteracoes = []
    for k, v in c["numeros"].items():
        if v > nums.get(k, 0):
            alteracoes.append(f"{ROTULO_NUM.get(k, k)}: {nums.get(k, 'n/d')} → {v}")
            nums[k] = v
    if alteracoes:
        mudancas["numeros"] = nums
        eventos.append(dict(ocorrencia_id=alvo["id"], tipo="numeros",
                            texto="Números divulgados mudaram (" + "; ".join(alteracoes) + "). Fonte: " + (noticia.get("veiculo") or ""),
                            url=noticia["url"]))
    if alvo["criticidade_origem"] == "automatica":
        crit = max(crit, K.criticidade(nums, False, False, [alvo["tipo_emergencia"]]), key=K.ORDEM_CRIT.get)
        if K.ORDEM_CRIT[crit] > K.ORDEM_CRIT[alvo["criticidade"]]:
            mudancas["criticidade"] = crit
            eventos.append(dict(ocorrencia_id=alvo["id"], tipo="criticidade",
                                texto=f"Criticidade sugerida subiu de {alvo['criticidade']} para {crit} (análise automática)."))
    if alvo["situacao_origem"] == "automatica" and ORDEM_SIT.index(sit) > ORDEM_SIT.index(alvo["situacao"]):
        mudancas["situacao"] = sit
        if nota_sit:
            eventos.append(dict(ocorrencia_id=alvo["id"], tipo="situacao", texto=nota_sit, url=noticia["url"]))
    ufs = list(dict.fromkeys(alvo["ufs"] + c["ufs"]))[:6]
    mudancas.update(ufs=ufs, atualizado_em=iso(agora()), qtd_noticias=alvo.get("qtd_noticias", 0) + 1,
                    menciona_fnsus=alvo.get("menciona_fnsus") or c["menciona_fnsus"],
                    menciona_agsus=alvo.get("menciona_agsus") or c["menciona_agsus"])
    db.update("ocorrencias", {"id": f"eq.{alvo['id']}"}, mudancas)
    db.insert("ocorrencia_eventos", eventos)
    return alvo["id"]


def situacao_sugerida(c: dict) -> tuple[str, str | None]:
    """Regras conservadoras: nunca transformar possibilidade em acionamento confirmado."""
    if c["acionamento"] and c["oficial"]:
        return "acionamento_confirmado", ("Fonte oficial informa mobilização da FN-SUS. Classificação automática: "
                                          "confirme no canal oficial antes de usar.")
    if c["menciona_fnsus"]:
        return "potencial_apoio_federal", "Imprensa menciona a FN-SUS. Sem confirmação oficial de acionamento."
    if c["calamidade"]:
        return "potencial_apoio_federal", "Decreto de calamidade pública citado. Possível demanda de apoio federal."
    if c["decreto_emergencia"]:
        return "monitoramento", None
    return "monitoramento", None


# ---------------- briefing diário por regras ----------------
def gerar_briefing(db, hoje: datetime | None = None) -> dict:
    hoje = hoje or agora()
    desde = iso(hoje - timedelta(hours=24))
    noticias = db.select("noticias", {"coletado_em": f"gte.{desde}"}, ordem="relevancia.desc", limite=300)
    ocorr = db.select("ocorrencias", {"situacao": "neq.encerrada", "atualizado_em": f"gte.{iso(hoje - timedelta(days=10))}"})
    eventos = db.select("ocorrencia_eventos", {"quando": f"gte.{desde}"}, ordem="quando.desc", limite=500)
    avisos = db.select("avisos_meteo", {"fim": f"gte.{iso(hoje)}"}, ordem="fim.asc", limite=500)
    fontes = db.select("fontes", colunas="id,nome,status,ultimo_sucesso,ultimo_erro")
    por_id = {o["id"]: o for o in ocorr}

    novas = [o for o in ocorr if o["inicio"] >= desde]
    agrav_ids = {e["ocorrencia_id"] for e in eventos if e["tipo"] in ("numeros", "criticidade", "situacao")}
    agravadas = [por_id[i] for i in agrav_ids if i in por_id and por_id[i] not in novas]
    fn = [n for n in noticias if "FN-SUS" in (n.get("instituicoes") or [])]
    ag = [n for n in noticias if "AgSUS" in (n.get("instituicoes") or [])]
    bases = [n for n in noticias if "Bases regionais" in (n.get("temas") or [])]
    normas = [n for n in noticias if n.get("categoria") == "normativas"]
    confirmados = [o for o in ocorr if o["situacao"] == "acionamento_confirmado"]
    graves = [a for a in avisos if a["severidade"] in ("vermelho", "laranja")]
    atencao = sorted([o for o in ocorr if o["criticidade"] in ("vermelho", "laranja")],
                     key=lambda o: (-K.ORDEM_CRIT[o["criticidade"]], o["atualizado_em"]), reverse=False)
    fora = [f for f in fontes if f["status"] == "erro"]

    def nl(n):
        return f"- {n['titulo']} ({n.get('veiculo') or 'fonte'}) — {n['url']}"

    def ol(o):
        num = "; ".join(f"{ROTULO_NUM.get(k, k)}: {v}" for k, v in (o.get("numeros") or {}).items()) or "números não informados"
        return f"- [{o['criticidade'].upper()}] {o['titulo']} — {num}"

    avisos_agr: dict[tuple, set] = {}
    for a in graves:
        avisos_agr.setdefault((a["severidade"], a["evento"]), set()).update(a.get("ufs") or [])
    data_txt = hoje.astimezone(timezone(timedelta(hours=-3))).strftime("%d/%m/%Y")
    s = [f"# Briefing diário SITUA FN-SUS — {data_txt}",
         "_Gerado automaticamente por regras, sem IA. Ferramenta de apoio à gestão; não substitui informação oficial._", "",
         "## Panorama das últimas 24 horas",
         f"- Notícias e publicações novas coletadas: {len(noticias)}",
         f"- Ocorrências ativas em monitoramento: {len(ocorr)} (vermelho: {sum(o['criticidade']=='vermelho' for o in ocorr)}, "
         f"laranja: {sum(o['criticidade']=='laranja' for o in ocorr)})",
         f"- Novas ocorrências identificadas: {len(novas)}",
         f"- Avisos meteorológicos vigentes de perigo ou grande perigo (INMET): {len(graves)}", ""]
    secoes = [
        ("Novas emergências identificadas", [ol(o) for o in novas[:10]]),
        ("Situações com agravamento ou atualização de números", [ol(o) for o in agravadas[:10]]),
        ("Mobilizações da FN-SUS informadas por fonte oficial (classificação automática, verificar)", [ol(o) for o in confirmados[:10]]),
        ("Força Nacional do SUS — notícias", [nl(n) for n in fn[:8]]),
        ("AgSUS — notícias", [nl(n) for n in ag[:6]]),
        ("Bases regionais", [nl(n) for n in bases[:5]]),
        ("Alertas para os próximos dias (INMET)", [f"- [{sev.upper()}] {ev} — {', '.join(sorted(u)) or 'UF não identificada'}"
                                                   for (sev, ev), u in sorted(avisos_agr.items(), key=lambda kv: kv[0][0] != 'vermelho')][:12]),
        ("Situações que demandam atenção da coordenação", [ol(o) for o in atencao[:8]]),
        ("Normativas e publicações oficiais", [nl(n) for n in normas[:6]]),
        ("Principais notícias", [nl(n) for n in noticias[:8]]),
    ]
    for titulo, linhas in secoes:
        s += [f"## {titulo}", *(linhas or ["- Nada registrado no período."]), ""]
    s += ["## Fontes consultadas",
          f"- {len(fontes) - len(fora)} de {len(fontes)} fontes responderam na última coleta."]
    s += [f"- Fonte indisponível: {f['nome']} ({(f.get('ultimo_erro') or '')[:80]})" for f in fora]
    texto = "\n".join(s)
    conteudo = dict(total_noticias=len(noticias), ocorrencias_ativas=len(ocorr), novas=[o["id"] for o in novas],
                    agravadas=[o["id"] for o in agravadas], avisos_graves=len(graves), fontes_com_erro=[f["id"] for f in fora])
    data = hoje.astimezone(timezone(timedelta(hours=-3))).date().isoformat()
    db.upsert("briefings", dict(data=data, gerado_em=iso(agora()), origem="regras", conteudo=conteudo, texto=texto), "data")
    return dict(data=data, texto=texto, conteudo=conteudo)


# ---------------- utilidades ----------------
def marcar_fonte(db, f, status, n):
    v = dict(ultima_coleta=iso(agora()), status=status, itens_ultima=n, ultimo_erro=None)
    if status in ("ok", "sem_novidade"):
        v["ultimo_sucesso"] = iso(agora())
    if f.get("_etag") or f.get("_lm"):
        v.update(etag=f.get("_etag"), last_modified=f.get("_lm"))
    db.update("fontes", {"id": f"eq.{f['id']}"}, v)


def registrar_erro(db, f, ex, log):
    msg = f"{type(ex).__name__}: {ex}"[:400]
    log["erros"].append({"fonte": f["id"], "erro": msg})
    try:
        db.update("fontes", {"id": f"eq.{f['id']}"}, dict(ultima_coleta=iso(agora()), status="erro", ultimo_erro=msg))
    except Exception:
        pass


def sincronizar_fontes(db) -> list[dict]:
    db.upsert("fontes", [{k: f.get(k, False if k == "oficial" else None) for k in ("id", "nome", "url", "categoria", "oficial")}
                         for f in C.FONTES], "id")
    do_banco = {r["id"]: r for r in db.select("fontes")}
    return [{**f, **do_banco.get(f["id"], {}), "filtro": f.get("filtro"), "parser": f.get("parser")} for f in C.FONTES]


def deve_rodar(db, chave: str, forcar: bool) -> bool:
    if forcar:
        return True
    linhas = db.select("config", {"chave": f"eq.{chave}"})
    freq = linhas[0]["valor"] if linhas else "1h"
    horas = C.FREQ_HORAS.get(freq, 1)
    if horas is None:
        return False
    return horas <= 1 or horas >= 24 or agora().hour % horas == 0


def main(argv=None):
    from .db import SupabaseDB
    ap = argparse.ArgumentParser()
    ap.add_argument("modos", nargs="+", choices=["alertas", "noticias", "normativas", "briefing"])
    ap.add_argument("--forcar", action="store_true")
    ap.add_argument("--origem", default="agendada")
    a = ap.parse_args(argv)
    db = SupabaseDB()
    fontes = sincronizar_fontes(db)
    log = dict(novos=0, atualizados=0, ignorados=0, erros=[])
    reg = db.insert("coletas_log", dict(modo=",".join(a.modos), origem=a.origem))[0]
    chaves = {"alertas": "freq_alertas", "noticias": "freq_noticias", "normativas": "freq_normativas", "briefing": "briefing_regras"}
    for modo in a.modos:
        if modo == "briefing":
            cfg = db.select("config", {"chave": "eq.briefing_regras"})
            if a.forcar or not cfg or cfg[0]["valor"] is not False:
                gerar_briefing(db)
            continue
        if not deve_rodar(db, chaves[modo], a.forcar):
            print(f"{modo}: pulado pela configuração de frequência")
            continue
        if modo == "alertas":
            coletar_alertas(db, fontes, log)
        else:
            coletar_noticias(db, fontes, modo, log)
    if "normativas" in a.modos:
        try:
            db.rpc("limpar_antigos")
        except Exception as ex:
            log["erros"].append({"fonte": "limpeza", "erro": str(ex)[:200]})
    db.update("coletas_log", {"id": f"eq.{reg['id']}"}, dict(fim=iso(agora()), **log))
    print(f"Coleta concluída: {log['novos']} novos, {log['atualizados']} avisos, {log['ignorados']} ignorados, {len(log['erros'])} erros")
    for e in log["erros"]:
        print("  erro:", e)
    return 0


if __name__ == "__main__":
    sys.exit(main())
