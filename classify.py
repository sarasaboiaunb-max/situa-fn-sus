"""Classificação por regras (sem IA): tipo de emergência, UF, números, relevância e criticidade."""
import hashlib
import html
import re
import unicodedata
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

from . import config as C


def sem_acento(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    return "".join(ch for ch in s if not unicodedata.combining(ch))


def norm(s: str) -> str:
    return " " + re.sub(r"\s+", " ", sem_acento(s).lower()) + " "


def limpar_html(s: str, limite: int = 600) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = html.unescape(re.sub(r"\s+", " ", s)).strip()
    return s[:limite] + ("…" if len(s) > limite else "")


def titulo_limpo(titulo: str, veiculo: str | None = None) -> str:
    t = (titulo or "").strip()
    if veiculo and t.endswith(" - " + veiculo):
        t = t[: -len(veiculo) - 3]
    return t.strip()


def hash_titulo(titulo: str) -> str:
    t = norm(re.sub(r"\s[-–|]\s[^-–|]{2,60}$", "", titulo or ""))
    t = re.sub(r"[^a-z0-9 ]", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    return hashlib.sha1(t.encode()).hexdigest()[:20]


def url_canonica(url: str) -> str:
    p = urlsplit(url or "")
    q = [(k, v) for k, v in parse_qsl(p.query) if not k.lower().startswith(("utm_", "fbclid", "gclid", "oc"))]
    return urlunsplit((p.scheme.lower(), p.netloc.lower().removeprefix("www."), p.path.rstrip("/"), urlencode(q), ""))


def hash_url(url: str) -> str:
    return hashlib.sha1(url_canonica(url).encode()).hexdigest()[:24]


def dominio_oficial(url: str) -> bool:
    host = urlsplit(url or "").netloc.lower()
    return any(host == d or host.endswith("." + d) for d in C.DOMINIOS_OFICIAIS)


def tipos_emergencia(t: str) -> list[str]:
    return [tipo for tipo, termos in C.TIPOS.items() if any(term in t for term in termos)]


def ufs_do_texto(original: str) -> list[str]:
    t = norm(re.sub(r"[^\w\s]", " ", original or ""))
    achadas: list[str] = []
    # siglas em maiúsculas com contexto: "(RS)", "-RS", "/RS", "em RS"
    for m in re.finditer(r"(?:\(|-\s?|–\s?|/|\bem |\bno |\bna |\bdo |\bda |, )([A-Z]{2})\b", original or ""):
        if m.group(1) in C.UFS:
            achadas.append(m.group(1))
    # nomes por extenso, do mais longo ao mais curto, removendo o trecho para não contar "mato grosso" dentro de "mato grosso do sul"
    for uf, nome in sorted(C.UFS.items(), key=lambda kv: -len(kv[1])):
        alvo = f" {nome} "
        if uf in C.UFS_AMBIGUAS:
            padroes = [f" no {nome} ", f" do {nome} ", f" ao {nome} ", f" estado do {nome} ", f" na {nome} ",
                       f" da {nome} ", f" em {nome} ", f" de {nome} ", f" estado de {nome} "]
            if nome in ("para",):
                padroes = [f" no {nome} ", f" do {nome} ", f" estado do {nome} ", f" ao {nome} "]
            if any(p in t for p in padroes):
                achadas.append(uf)
                t = t.replace(nome, " ")
        elif alvo in t:
            achadas.append(uf)
            t = t.replace(alvo, " ")
    for cap, uf in C.CAPITAIS.items():
        if f" {cap} " in t:
            achadas.append(uf)
    vistas: list[str] = []
    for uf in achadas:
        if uf not in vistas:
            vistas.append(uf)
    return vistas[:4]


GENTILICOS = {"acreano": "AC", "alagoano": "AL", "amapaense": "AP", "amazonense": "AM", "baiano": "BA", "cearense": "CE",
    "capixaba": "ES", "goiano": "GO", "maranhense": "MA", "sul-mato-grossense": "MS", "sul mato-grossense": "MS",
    "mato-grossense": "MT", "mineiro": "MG", "mineira": "MG", "paraense": "PA", "paraibano": "PB", "paranaense": "PR",
    "pernambucano": "PE", "piauiense": "PI", "fluminense": "RJ", "potiguar": "RN", "gaucho": "RS", "gaucha": "RS",
    "rondoniense": "RO", "roraimense": "RR", "catarinense": "SC", "paulista": "SP", "sergipano": "SE", "tocantinense": "TO"}


def ufs_area_inmet(area: str) -> list[str]:
    """Áreas do INMET usam mesorregiões ("Sul Goiano", "Triângulo Mineiro"): reconhece gentílicos além dos nomes."""
    ufs = ufs_do_texto(area)
    t = " " + re.sub(r"[^a-z\- ]", " ", sem_acento(area or "").lower()) + " "
    for g, uf in sorted(GENTILICOS.items(), key=lambda kv: -len(kv[0])):
        if re.search(rf"[ ]{re.escape(g)}s?[ ]", t):
            t = t.replace(g, " ")
            if uf not in ufs:
                ufs.append(uf)
    return ufs[:27]


_NUM = r"(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:\s*mil)?"
_PADROES_NUM = {
    "obitos": r"(?:mortes|mortos|obitos|vitimas fatais)",
    "feridos": r"(?:feridos|feridas)",
    "desabrigados": r"(?:desabrigad[oa]s)",
    "desalojados": r"(?:desalojad[oa]s)",
    "afetados": r"(?:pessoas (?:afetadas|atingidas)|afetados|atingidos)",
    "casos": r"(?:casos(?: confirmados| suspeitos)?)",
    "municipios": r"(?:municipios|cidades)(?: afetad[oa]s| atingid[oa]s| em (?:situacao de )?emergencia)?",
}


def _para_int(txt: str, inteiro: str) -> int:
    v = int(re.sub(r"[.\s]", "", inteiro))
    return v * 1000 if "mil" in txt and v < 1000 else v


def numeros(t: str) -> dict:
    """Extrai números do texto já normalizado. Guarda o maior valor de cada tipo."""
    out: dict[str, int] = {}
    for chave, rotulo in _PADROES_NUM.items():
        for m in re.finditer(_NUM + r"\s+(?:\w+\s+){0,2}?" + rotulo, t):
            try:
                v = _para_int(m.group(0), m.group(1))
            except ValueError:
                continue
            if 0 < v < 50_000_000:
                out[chave] = max(out.get(chave, 0), v)
    return out


def classificar(titulo: str, resumo: str, url: str, fonte: dict) -> dict:
    original = f"{titulo}. {resumo}"
    t = norm(original)
    tipos = tipos_emergencia(t)
    fnsus = any(x in t for x in C.TERMOS_FNSUS)
    agsus = any(x in t for x in C.TERMOS_AGSUS)
    oficial = bool(fonte.get("oficial")) or dominio_oficial(url)
    nums = numeros(t)
    ufs = ufs_do_texto(original)
    calamidade = any(x in t for x in C.TERMOS_DECRETO_CALAMIDADE)
    decreto_emerg = any(x in t for x in C.TERMOS_DECRETO_EMERGENCIA)
    instituicoes = [n for n, ok in (("FN-SUS", fnsus), ("AgSUS", agsus),
                                    ("Ministério da Saúde", " ministerio da saude " in t),
                                    ("Defesa Civil", " defesa civil " in t),
                                    ("INMET", " inmet " in t), ("Anvisa", " anvisa " in t),
                                    ("Fiocruz", " fiocruz " in t)) if ok]
    temas = []
    if fnsus: temas.append("Força Nacional do SUS")
    if agsus: temas.append("AgSUS")
    if calamidade or decreto_emerg: temas.append("Decretos de emergência")
    if "base" in t and fnsus: temas.append("Bases regionais")
    if any(x in t for x in ("edital", "processo seletivo", "selecao", "contratac")): temas.append("Editais e seleção")
    if tipos: temas.append("Emergências")
    rel = (50 if fnsus else 0) + (30 if agsus else 0) + (20 if oficial else 0) + 10 * min(len(tipos), 3) \
        + (10 if nums else 0) + (15 if calamidade else 0) + (10 if decreto_emerg else 0) + (5 if ufs else 0)
    return dict(tipos_emergencia=tipos, ufs=ufs, numeros=nums, oficial=oficial, instituicoes=instituicoes,
                temas=temas, relevancia=rel, menciona_fnsus=fnsus, menciona_agsus=agsus,
                calamidade=calamidade, decreto_emergencia=decreto_emerg,
                acionamento=fnsus and any(v in t for v in C.VERBOS_ACIONAMENTO))


def relevante(c: dict) -> bool:
    principais = [x for x in c["tipos_emergencia"] if x not in C.TIPOS_QUALIFICADORES]
    return bool(principais) or c["menciona_fnsus"] or c["menciona_agsus"] or c["calamidade"] or c["decreto_emergencia"]


def criticidade(nums: dict, calamidade: bool, decreto: bool, tipos: list[str]) -> str:
    """Análise de apoio automática — não substitui classificação oficial."""
    ob, desab = nums.get("obitos", 0), nums.get("desabrigados", 0) + nums.get("desalojados", 0)
    if calamidade or ob >= 10 or desab >= 1000 or "multiplas_vitimas" in tipos and ob >= 3:
        return "vermelho"
    if decreto or ob >= 1 or desab >= 100 or nums.get("feridos", 0) >= 10 or "emergencia_sanitaria" in tipos:
        return "laranja"
    if tipos:
        return "amarelo"
    return "verde"


ORDEM_CRIT = {"verde": 0, "amarelo": 1, "laranja": 2, "vermelho": 3}
