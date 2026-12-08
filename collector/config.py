"""Configuração do coletor: fontes, palavras-chave e regras. Nada aqui usa IA."""
from urllib.parse import quote_plus


def google_news(q: str, janela: str = "2d") -> str:
    return ("https://news.google.com/rss/search?q=" + quote_plus(f"{q} when:{janela}")
            + "&hl=pt-BR&gl=BR&ceid=BR:pt-419")


# filtro: "todas" guarda tudo; "relevantes" só guarda itens com termo de emergência, FN-SUS ou AgSUS
FONTES = [
    # --- alertas (de hora em hora) ---
    dict(id="inmet-avisos", nome="INMET — Avisos meteorológicos", categoria="alertas", oficial=True,
         url="https://apiprevmet3.inmet.gov.br/avisos/rss", parser="inmet"),
    # --- notícias (de hora em hora) ---
    dict(id="gn-fnsus", nome="Busca: Força Nacional do SUS", categoria="noticias", filtro="todas",
         url=google_news('"Força Nacional do SUS" OR "FN-SUS" OR "FNSUS"')),
    dict(id="gn-agsus", nome="Busca: AgSUS", categoria="noticias", filtro="todas",
         url=google_news('AgSUS OR "Agência Brasileira de Apoio à Gestão do SUS"')),
    dict(id="gn-ms-emergencia", nome="Busca: Ministério da Saúde — emergências", categoria="noticias", filtro="relevantes",
         url=google_news('"Ministério da Saúde" (emergência OR desastre OR surto OR calamidade)')),
    dict(id="gn-calamidade", nome="Busca: decretos de emergência e calamidade", categoria="noticias", filtro="relevantes",
         url=google_news('"estado de calamidade pública" OR "situação de emergência" decreta')),
    dict(id="gn-desastres", nome="Busca: desastres e saúde", categoria="noticias", filtro="relevantes",
         url=google_news('(enchente OR inundação OR deslizamento OR desabrigados OR desalojados) saúde')),
    dict(id="gn-surtos", nome="Busca: surtos e epidemias", categoria="noticias", filtro="relevantes",
         url=google_news('surto OR epidemia OR "emergência em saúde pública"')),
    dict(id="gn-queimadas", nome="Busca: queimadas e estiagem", categoria="noticias", filtro="relevantes",
         url=google_news('(queimadas OR "incêndio florestal" OR estiagem OR seca) saúde')),
    dict(id="gn-indigena", nome="Busca: emergências em territórios indígenas", categoria="noticias", filtro="relevantes",
         url=google_news('(indígena OR indígenas) (emergência OR desassistência OR "crise sanitária")')),
    dict(id="gn-vitimas", nome="Busca: eventos com múltiplas vítimas", categoria="noticias", filtro="relevantes",
         url=google_news('"múltiplas vítimas" OR "acidente grave" OR tragédia hospital feridos')),
    dict(id="gn-rede", nome="Busca: sobrecarga da rede de saúde", categoria="noticias", filtro="relevantes",
         url=google_news('(hospital OR UPA OR "rede de saúde") (superlotação OR colapso OR interrompido OR desabastecimento)')),
    dict(id="agencia-brasil", nome="Agência Brasil — últimas", categoria="noticias", filtro="relevantes", oficial=False,
         url="https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml"),
    # --- normativas (diário) ---
    dict(id="gn-dou", nome="Busca: Diário Oficial (FN-SUS/AgSUS/ESPIN)", categoria="normativas", filtro="todas",
         url=google_news('site:in.gov.br ("Força Nacional do SUS" OR AgSUS OR "Emergência em Saúde Pública")', "3d")),
    dict(id="gn-reconhecimento", nome="Busca: reconhecimento federal de emergência", categoria="normativas", filtro="relevantes",
         url=google_news('"reconhece situação de emergência" OR "reconhecimento federal" OR "reconhece estado de calamidade"', "3d")),
    dict(id="gn-portarias", nome="Busca: portarias do MS sobre emergências", categoria="normativas", filtro="relevantes",
         url=google_news('portaria "Ministério da Saúde" (emergência OR "Força Nacional")', "3d")),
]

# Domínios considerados oficiais (governo). Notícia oficial ≠ classificação oficial do evento.
DOMINIOS_OFICIAIS = ("gov.br", "in.gov.br", "agenciagov.ebc.com.br", "agenciasus.org.br", "fiocruz.br",
                     "paho.org", "who.int", "inmet.gov.br", "cemaden.gov.br", "inpe.br")

# Tipos de emergência: termos já sem acento e em minúsculas
TIPOS = {
    "enchente": ["enchente", "inundac", "alagament", "cheia do rio", "transbord"],
    "deslizamento": ["deslizament", "desmoronament", "soterrad", "queda de barreira"],
    "chuvas": ["chuva intensa", "chuvas intensas", "temporal", "tempestade", "granizo", "vendaval", "ciclone", "tornado"],
    "incendio": ["queimada", "incendio florestal", "incendios florestais", "fogo em vegetacao"],
    "estiagem": ["estiagem", "seca ", "seca,", "seca.", "crise hidrica", "escassez hidrica"],
    "calor": ["onda de calor", "calor extremo"],
    "epidemia": ["surto", "epidemia", "dengue", "chikungunya", "zika", "oropouche", "febre amarela", "sarampo",
                 "influenza", "srag", "covid", "malaria", "colera", "meningite", "leptospirose", "mpox", "coqueluche"],
    "emergencia_sanitaria": ["emergencia em saude publica", "espin", "emergencia sanitaria", "crise sanitaria"],
    "humanitaria": ["crise humanitaria", "emergencia humanitaria", "refugiad", "migrantes"],
    "desastre_ambiental": ["rompimento de barragem", "barragem", "vazamento de oleo", "contaminacao", "desastre ambiental"],
    "multiplas_vitimas": ["multiplas vitimas", "acidente grave", "desabamento", "explosao", "massacre", "naufragio"],
    "indigena": ["indigena", "yanomami", "aldeia"],
    "rede_saude": ["superlotac", "colapso", "desabastecimento", "falta de leitos", "hospital interditado",
                   "unidade de saude atingida", "servicos de saude interrompidos"],
}
ROTULO_TIPO = {
    "enchente": "Enchente / inundação", "deslizamento": "Deslizamento", "chuvas": "Chuvas intensas / temporal",
    "incendio": "Incêndio florestal / queimada", "estiagem": "Seca / estiagem", "calor": "Calor extremo",
    "epidemia": "Epidemia / surto", "emergencia_sanitaria": "Emergência sanitária", "humanitaria": "Emergência humanitária",
    "desastre_ambiental": "Desastre ambiental", "multiplas_vitimas": "Múltiplas vítimas", "indigena": "Território indígena",
    "rede_saude": "Sobrecarga da rede de saúde", "evento_climatico": "Evento climático extremo",
}
# "indigena" e "rede_saude" qualificam, mas sozinhos não abrem ocorrência
TIPOS_QUALIFICADORES = {"indigena", "rede_saude"}

TERMOS_FNSUS = ["forca nacional do sus", "fn-sus", "fnsus", "forca nacional do sistema unico de saude"]
TERMOS_AGSUS = ["agsus", "agencia brasileira de apoio a gestao do sus", "agencia brasileira de apoio a gestao do sistema unico"]
VERBOS_ACIONAMENTO = ["mobiliz", "envia", "enviou", "acion", "chega", "chegou", "desloc", "atua ", "atuam", "inicia atendimento",
                      "equipes da forca nacional", "missao"]
TERMOS_DECRETO_CALAMIDADE = ["estado de calamidade", "calamidade publica"]
TERMOS_DECRETO_EMERGENCIA = ["situacao de emergencia", "decreta emergencia", "decretou emergencia"]

UFS = {
    "AC": "acre", "AL": "alagoas", "AP": "amapa", "AM": "amazonas", "BA": "bahia", "CE": "ceara", "DF": "distrito federal",
    "ES": "espirito santo", "GO": "goias", "MA": "maranhao", "MT": "mato grosso", "MS": "mato grosso do sul",
    "MG": "minas gerais", "PA": "para", "PB": "paraiba", "PR": "parana", "PE": "pernambuco", "PI": "piaui",
    "RJ": "rio de janeiro", "RN": "rio grande do norte", "RS": "rio grande do sul", "RO": "rondonia", "RR": "roraima",
    "SC": "santa catarina", "SP": "sao paulo", "SE": "sergipe", "TO": "tocantins",
}
# Nomes curtos ambíguos só contam com contexto ("no Pará", "do Pará", "estado do ...")
UFS_AMBIGUAS = {"PA", "AM", "MA", "PI", "SE", "AL", "ES", "TO", "AC", "AP", "RJ", "SP"}
CAPITAIS = {
    "rio branco": "AC", "maceio": "AL", "macapa": "AP", "manaus": "AM", "salvador": "BA", "fortaleza": "CE",
    "brasilia": "DF", "vitoria": "ES", "goiania": "GO", "sao luis": "MA", "cuiaba": "MT", "campo grande": "MS",
    "belo horizonte": "MG", "belem": "PA", "joao pessoa": "PB", "curitiba": "PR", "recife": "PE", "teresina": "PI",
    "natal": "RN", "porto alegre": "RS", "porto velho": "RO", "boa vista": "RR", "florianopolis": "SC",
    "aracaju": "SE", "palmas": "TO",
}
REGIAO = {
    "Norte": ["AC", "AP", "AM", "PA", "RO", "RR", "TO"], "Nordeste": ["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"],
    "Centro-Oeste": ["DF", "GO", "MT", "MS"], "Sudeste": ["ES", "MG", "RJ", "SP"], "Sul": ["PR", "RS", "SC"],
}

# Frequências em horas (config "Economia de créditos")
FREQ_HORAS = {"1h": 1, "3h": 3, "6h": 6, "12h": 12, "1d": 24, "desligado": None}
