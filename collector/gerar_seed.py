"""Gera supabase/seed.sql e web/data/seed.json a partir de collector/seed_data.json."""
import json
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent


def q(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (list, dict)):
        return "'" + json.dumps(v, ensure_ascii=False).replace("'", "''") + "'::jsonb"
    return "'" + str(v).replace("'", "''") + "'"


def arr(v):
    return "array[" + ",".join(q(x) for x in v) + "]::text[]" if v else "'{}'::text[]"


def main():
    d = json.loads((RAIZ / "collector/seed_data.json").read_text(encoding="utf-8"))
    sql = ["-- SITUA FN-SUS — carga inicial verificada em fontes públicas (08/12/2026).",
           "-- Rode depois de schema.sql. Pode rodar de novo: atualiza sem duplicar.", ""]
    for b in d["bases"]:
        sql.append("insert into bases(id,nome,cidade,uf,tipo,situacao,data_inauguracao,abrangencia,local,observacoes,fontes) values ("
                   + ",".join(q(b[k]) for k in ("id", "nome", "cidade", "uf", "tipo", "situacao", "data_inauguracao",
                                                  "abrangencia", "local", "observacoes", "fontes"))
                   + ") on conflict (id) do update set nome=excluded.nome, situacao=excluded.situacao, "
                     "data_inauguracao=excluded.data_inauguracao, local=excluded.local, observacoes=excluded.observacoes, "
                     "fontes=excluded.fontes, atualizado_em=now();")
    for o in d["operacoes"]:
        sql.append("insert into operacoes(id,nome,uf,municipios,tipo_emergencia,situacao,inicio,fim,contexto,profissionais,atendimentos,participacao_agsus,fontes) values ("
                   + ",".join([q(o["id"]), q(o["nome"]), q(o["uf"]), arr(o["municipios"]), q(o["tipo_emergencia"]),
                               q(o["situacao"]), q(o["inicio"]), q(o["fim"]), q(o["contexto"]), q(o["profissionais"]),
                               q(o["atendimentos"]), q(o["participacao_agsus"]), q(o["fontes"])])
                   + ") on conflict (id) do nothing;")
    for i in d["indicadores"]:
        sql.append("insert into indicadores(id,nome,valor,prefixo,unidade,referencia,fonte_titulo,fonte_url,data_fonte,divergencia) values ("
                   + ",".join(q(i[k]) for k in ("id", "nome", "valor", "prefixo", "unidade", "referencia", "fonte_titulo",
                                                  "fonte_url", "data_fonte", "divergencia"))
                   + ") on conflict (id) do update set valor=excluded.valor, divergencia=excluded.divergencia, atualizado_em=now();")
    m = d["missoes_por_ano"]
    for linha in m["dados"]:
        sql.append("insert into indicadores(id,nome,valor,unidade,referencia,fonte_titulo,fonte_url,divergencia) values ("
                   + ",".join([q(f"missoes-{linha['ano']}"), q(f"Missões em {linha['ano']}"), q(linha["missoes"]),
                               q("missões"), q(str(linha["ano"])), q(m["fonte_titulo"]), q(m["fonte_url"]),
                               q(m["nota"] if linha["missoes"] is None else None)])
                   + ") on conflict (id) do nothing;")
    (RAIZ / "supabase/seed.sql").write_text("\n".join(sql) + "\n", encoding="utf-8")
    (RAIZ / "web/data").mkdir(parents=True, exist_ok=True)
    (RAIZ / "web/data/seed.json").write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    print("seed.sql e seed.json gerados")


if __name__ == "__main__":
    main()
