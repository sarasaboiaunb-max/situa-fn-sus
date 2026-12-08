"""Acesso ao Supabase pela API REST (PostgREST), com a chave de serviço guardada nos segredos do GitHub."""
import json
import os

import requests


class SupabaseDB:
    def __init__(self, url: str | None = None, chave: str | None = None):
        self.url = (url or os.environ["SUPABASE_URL"]).rstrip("/") + "/rest/v1"
        chave = chave or os.environ["SUPABASE_SERVICE_KEY"]
        self.s = requests.Session()
        self.s.headers.update({"apikey": chave, "Authorization": f"Bearer {chave}",
                               "Content-Type": "application/json"})

    def _ok(self, r):
        if r.status_code >= 300:
            raise RuntimeError(f"Supabase {r.status_code}: {r.text[:300]}")
        return r.json() if r.text else []

    def select(self, tabela: str, filtros: dict | None = None, colunas: str = "*", ordem: str | None = None,
               limite: int | None = None) -> list[dict]:
        p = {"select": colunas, **(filtros or {})}
        if ordem: p["order"] = ordem
        if limite: p["limit"] = str(limite)
        return self._ok(self.s.get(f"{self.url}/{tabela}", params=p, timeout=30))

    def insert(self, tabela: str, linhas: list[dict] | dict) -> list[dict]:
        return self._ok(self.s.post(f"{self.url}/{tabela}", data=json.dumps(linhas, default=str),
                                    headers={"Prefer": "return=representation"}, timeout=30))

    def upsert(self, tabela: str, linhas: list[dict] | dict, conflito: str) -> list[dict]:
        return self._ok(self.s.post(f"{self.url}/{tabela}", params={"on_conflict": conflito},
                                    data=json.dumps(linhas, default=str),
                                    headers={"Prefer": "resolution=merge-duplicates,return=representation"}, timeout=30))

    def update(self, tabela: str, filtros: dict, valores: dict) -> list[dict]:
        return self._ok(self.s.patch(f"{self.url}/{tabela}", params=filtros, data=json.dumps(valores, default=str),
                                     headers={"Prefer": "return=representation"}, timeout=30))

    def rpc(self, nome: str, args: dict | None = None):
        return self._ok(self.s.post(f"{self.url}/rpc/{nome}", data=json.dumps(args or {}), timeout=60))
