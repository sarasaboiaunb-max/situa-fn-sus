"""Testes do coletor sem rede e sem Supabase: banco falso em memória e feeds de exemplo."""
import itertools
import re
from datetime import datetime, timezone

from collector import classify as K
from collector import coletor as Co


class FakeDB:
    def __init__(self):
        self.t = {}
        self.ids = itertools.count(1)

    def _match(self, row, filtros):
        for col, expr in (filtros or {}).items():
            op, _, val = expr.partition(".")
            v = row.get(col)
            if op == "eq" and str(v) != val: return False
            if op == "neq" and str(v) == val: return False
            if op == "gte" and (v is None or str(v) < val): return False
            if op == "in" and str(v) not in val.strip("()").split(","): return False
        return True

    def select(self, tabela, filtros=None, colunas="*", ordem=None, limite=None):
        rows = [dict(r) for r in self.t.get(tabela, []) if self._match(r, filtros)]
        if ordem:
            col, _, d = ordem.partition(".")
            rows.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=d == "desc")
        return rows[:limite] if limite else rows

    def insert(self, tabela, linhas):
        linhas = linhas if isinstance(linhas, list) else [linhas]
        out = []
        for l in linhas:
            r = dict(l)
            r.setdefault("id", next(self.ids))
            if tabela == "ocorrencias":
                r.setdefault("criticidade_origem", "automatica"); r.setdefault("situacao_origem", "automatica")
            if tabela == "noticias":
                r.setdefault("coletado_em", Co.iso(Co.agora()))
            if tabela == "ocorrencia_eventos":
                r.setdefault("quando", Co.iso(Co.agora()))
            self.t.setdefault(tabela, []).append(r)
            out.append(dict(r))
        return out

    def upsert(self, tabela, linhas, conflito):
        linhas = linhas if isinstance(linhas, list) else [linhas]
        for l in linhas:
            atual = next((r for r in self.t.get(tabela, []) if r.get(conflito) == l[conflito]), None)
            if atual: atual.update(l)
            else: self.t.setdefault(tabela, []).append(dict(l))
        return linhas

    def update(self, tabela, filtros, valores):
        out = []
        for r in self.t.get(tabela, []):
            if self._match(r, filtros):
                r.update(valores); out.append(r)
        return out

    def rpc(self, nome, args=None):
        return []


RSS_GN = """<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
<item><title>Força Nacional do SUS mobiliza equipes para atender população atingida por temporal em Tupanciretã (RS) - Ministério da Saúde</title>
<link>https://news.google.com/rss/articles/A1</link><pubDate>Sat, 21 Nov 2026 15:00:00 GMT</pubDate>
<source url="https://www.gov.br">Ministério da Saúde</source></item>
<item><title>Temporal deixa 2 mortos e 350 desalojados no Rio Grande do Sul - G1</title>
<link>https://news.google.com/rss/articles/A2</link><pubDate>Sat, 21 Nov 2026 16:00:00 GMT</pubDate>
<source url="https://g1.globo.com">G1</source></item>
<item><title>Temporal deixa 2 mortos e 350 desalojados no Rio Grande do Sul - Folha</title>
<link>https://news.google.com/rss/articles/A3</link><pubDate>Sat, 21 Nov 2026 16:10:00 GMT</pubDate>
<source url="https://folha.uol.com.br">Folha</source></item>
<item><title>Receita de bolo de cenoura fica pronta em 30 minutos - Blog</title>
<link>https://news.google.com/rss/articles/A4</link><pubDate>Sat, 21 Nov 2026 16:10:00 GMT</pubDate>
<source url="https://blog.example">Blog</source></item>
</channel></rss>"""

RSS_INMET = """<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Avisos</title>
<item><title>Aviso de Perigo. Chuvas Intensas</title><link>https://alertas2.inmet.gov.br/55001</link>
<guid>https://alertas2.inmet.gov.br/55001</guid><pubDate>Tue, 08 Dec 2026 12:00:00 -0300</pubDate>
<description><![CDATA[<table><tr><th align="left">Status</th><td>Aviso</td></tr>
<tr><th align="left">Evento</th><td>Chuvas Intensas</td></tr>
<tr><th align="left">Severidade</th><td>Perigo</td></tr>
<tr><th align="left">Início</th><td>2026-12-08 10:00:00.0</td></tr>
<tr><th align="left">Fim</th><td>2026-12-09 10:00:00.0</td></tr>
<tr><th align="left">Descrição</th><td>Chuva entre 30 e 60 mm/h.</td></tr>
<tr><th align="left">Área</th><td>Aviso para as Áreas: Sul Goiano, Leste de Mato Grosso do Sul, Triângulo Mineiro/Alto Paranaíba</td></tr>
</table>]]></description></item></channel></rss>"""


def fonte_gn(filtro="relevantes"):
    return dict(id="gn-teste", nome="Busca teste", categoria="noticias", url="x", filtro=filtro, ativa=True)


def test_ufs_e_numeros():
    assert K.ufs_do_texto("Temporal em Tupanciretã (RS)") == ["RS"]
    assert K.ufs_do_texto("Chuvas no Mato Grosso do Sul e em Goiás") == ["MS", "GO"]
    assert "PA" not in K.ufs_do_texto("Equipes seguem para atender a população")
    assert K.ufs_do_texto("Missão no Pará") == ["PA"]
    assert K.ufs_do_texto("FN-SUS chega a Manaus") == ["AM"]
    n = K.numeros(K.norm("Temporal deixa 2 mortos, 1.250 desabrigados e 3 mil pessoas afetadas"))
    assert n == {"obitos": 2, "desabrigados": 1250, "afetados": 3000}


def test_classificacao_e_criticidade():
    c = K.classificar("Prefeitura decreta estado de calamidade pública após enchente", "", "https://g1.globo.com/x", {})
    assert "enchente" in c["tipos_emergencia"] and c["calamidade"] and K.relevante(c)
    assert K.criticidade(c["numeros"], c["calamidade"], c["decreto_emergencia"], c["tipos_emergencia"]) == "vermelho"
    assert not K.relevante(K.classificar("Receita de bolo", "", "https://x.com", {}))
    assert K.dominio_oficial("https://www.gov.br/saude/x") and not K.dominio_oficial("https://govbr.fake.com")


def test_pipeline_noticias_duplicidade_e_ocorrencia():
    db = FakeDB()
    import feedparser
    log = dict(novos=0, atualizados=0, ignorados=0, erros=[])
    Co.processar_entradas(db, fonte_gn(), feedparser.parse(RSS_GN).entries, "noticias", log)
    noticias = db.t["noticias"]
    assert log["novos"] == 2, log                     # bolo ignorado, Folha duplicada pelo título
    assert log["ignorados"] == 2
    assert noticias[0]["oficial"] is True and "FN-SUS" in noticias[0]["instituicoes"]
    assert noticias[0]["titulo"].endswith("(RS)")     # sufixo " - Ministério da Saúde" removido
    ocs = db.t["ocorrencias"]
    assert len(ocs) == 1, ocs                         # as duas notícias caem na mesma ocorrência
    o = ocs[0]
    assert o["ufs"] == ["RS"] and o["situacao"] == "acionamento_confirmado"
    assert o["numeros"] == {"obitos": 2, "desalojados": 350}
    assert o["criticidade"] == "laranja" and o["qtd_noticias"] == 2
    tipos = [e["tipo"] for e in db.t["ocorrencia_eventos"]]
    assert "criada" in tipos and "numeros" in tipos and "situacao" in tipos
    # rodar de novo não duplica nada
    log2 = dict(novos=0, atualizados=0, ignorados=0, erros=[])
    Co.processar_entradas(db, fonte_gn(), feedparser.parse(RSS_GN).entries, "noticias", log2)
    assert log2["novos"] == 0 and len(db.t["noticias"]) == 2


def test_imprensa_nao_confirma_acionamento():
    c = K.classificar("Força Nacional do SUS pode ser enviada a Petrópolis após enchente no Rio de Janeiro", "",
                      "https://jornal.com/x", {})
    sit, nota = Co.situacao_sugerida(c)
    assert sit == "potencial_apoio_federal" and "Sem confirmação" in nota


def test_inmet():
    avisos = Co.parse_inmet(RSS_INMET.encode())
    assert len(avisos) == 1
    a = avisos[0]
    assert a["severidade"] == "laranja" and a["evento"] == "Chuvas Intensas"
    assert set(a["ufs"]) == {"MS", "GO", "MG"}, a["ufs"] and a["fim"].day == 9


def test_briefing():
    db = FakeDB()
    import feedparser
    log = dict(novos=0, atualizados=0, ignorados=0, erros=[])
    Co.processar_entradas(db, fonte_gn(), feedparser.parse(RSS_GN).entries, "noticias", log)
    for o in db.t["ocorrencias"]:
        o["inicio"] = Co.iso(Co.agora())
    db.upsert("avisos_meteo", [dict(id="1", evento="Chuvas Intensas", severidade="vermelho", ufs=["SC"],
                                    fim=Co.iso(datetime(2099, 1, 1, tzinfo=timezone.utc)))], "id")
    db.t["fontes"] = [dict(id="a", nome="A", status="ok"), dict(id="b", nome="B", status="erro", ultimo_erro="timeout")]
    b = Co.gerar_briefing(db)
    t = b["texto"]
    assert "Novas emergências identificadas" in t and "Tupanciretã" in t
    assert "[VERMELHO] Chuvas Intensas — SC" in t
    assert "Fonte indisponível: B" in t
    assert db.t["briefings"][0]["origem"] == "regras"
