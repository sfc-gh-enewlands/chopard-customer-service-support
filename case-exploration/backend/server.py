"""Local API for the app's Settings page: list targets, switch the active one, test it, refresh data.

    python server.py            # http://127.0.0.1:8787, proxied by Vite at /api

Endpoints
    GET  /api/targets                 targets from targets.toml (parameters only, no credentials) + active
    PUT  /api/targets/active          {"name": "<target>"}  switch the active target
    POST /api/targets/<name>/test     connect and check that source and gold tables exist (metadata only)
    POST /api/export                  re-export gold-ttr.json from the active target's gold layer

    GET  /api/support/queue?topic=&lang=&channel=&country=&q=   product-information cases still needing a human
    GET  /api/support/cases/<case_number>       thread, agent draft and everything it was grounded on
    POST /api/support/cases/<case_number>/action  {"action": "approved"|"rejected"|"replied", "body", "reason",
                                                   "reject_code", "review_seconds"}
    GET  /api/workbench/overview                  open cases by workbench category (Workbench overview)
    GET  /api/performance/ttr?by=type|channel&sr=0|1  cases closed in the last 12 months by a dimension and month
    GET  /api/academy                             agent registry, acceptance rates and promotion readiness
    GET  /api/explore/cases?from=&to=             cases received by Salesforce Type, in total and per week
"""
import json
import re
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import export_gold
import support
import targets

HOST, PORT = "127.0.0.1", 8787
GOLD_TABLES = {
    "star": ["FCT_CASE", "FCT_BACKLOG_DAILY", "DIM_DATE", "DIM_OWNER", "DIM_GEOGRAPHY"],
    "fact_only": ["FCT_CASE"],
}


def split_name(location: str) -> tuple[str, str]:
    """'BRZ."CASE"' -> ('BRZ', 'CASE'); 'AI_CUSTOMER_SERVICE.GLD_FCT_CASE' -> (..., 'GLD_FCT_CASE')."""
    schema, _, name = location.partition(".")
    return schema.strip('"'), name.strip('"')


def test(t: targets.Target) -> dict:
    con = t.connect()
    cur = con.cursor()
    account, user, role, wh, db = cur.execute(
        "select current_account(), current_user(), current_role(), current_warehouse(), current_database()"
    ).fetchone()

    def exists(location: str) -> bool:
        schema, name = split_name(location)
        sql = f"select count(*) from {t.database}.information_schema.tables where table_schema = %s and table_name = %s"
        return cur.execute(sql, (schema, name)).fetchone()[0] > 0

    sources = {k: exists(v) for k, v in t.sources.items()}
    gold = {g: exists(t.layers["gld"] + g) for g in GOLD_TABLES.get(t.gold_model, GOLD_TABLES["star"])}
    con.close()
    return {
        "ok": True,
        "session": {"account": account, "user": user, "role": role, "warehouse": wh, "database": db},
        "sources": sources,
        "gold": gold,
        "gold_model": t.gold_model,
        "ready": all(gold.values()),
    }


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: dict) -> None:
        data = json.dumps(body, default=str).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}") if n else {}

    def _run(self, fn) -> None:
        try:
            self._send(200, fn())
        except targets.TargetError as e:
            self._send(400, {"ok": False, "error": str(e)})
        except Exception as e:  # connection failures, missing tables: report, keep serving
            traceback.print_exc()
            self._send(502, {"ok": False, "error": str(e).splitlines()[0][:400]})

    def do_GET(self) -> None:
        url = urlparse(self.path)
        if url.path == "/api/support/queue":
            qs = {k: v[0] for k, v in parse_qs(url.query).items()}
            return self._run(lambda: support.queue(targets.get(), {k: qs.get(k) for k in support.FILTERS}, qs.get("q")))
        m = re.fullmatch(r"/api/support/cases/(\w+)", url.path)
        if m:
            return self._run(lambda: support.case(targets.get(), m.group(1)))
        if url.path == "/api/workbench/overview":
            return self._run(lambda: support.workbench_overview(targets.get()))
        if url.path == "/api/performance/ttr":
            q = parse_qs(url.query)
            dim, include_sr = q.get("by", ["type"])[0], q.get("sr", ["1"])[0] != "0"
            return self._run(lambda: support.ttr_breakdown(targets.get(), dim, include_sr))
        if url.path == "/api/explore/cases":
            q = parse_qs(url.query)
            return self._run(lambda: support.cases_received(targets.get(), q.get("from", [None])[0], q.get("to", [None])[0]))
        if url.path == "/api/academy":
            return self._run(lambda: support.academy(targets.get()))
        if self.path == "/api/targets":
            def listing():
                ts, default = targets.load()
                return {"active": targets.active_name(), "default": default, "targets": [t.public() for t in ts.values()]}
            return self._run(listing)
        self._send(404, {"ok": False, "error": "not found"})

    def do_PUT(self) -> None:
        if self.path == "/api/targets/active":
            return self._run(lambda: {"ok": True, "active": targets.set_active(str(self._body().get("name", ""))).name})
        self._send(404, {"ok": False, "error": "not found"})

    def do_POST(self) -> None:
        a = re.fullmatch(r"/api/support/cases/(\w+)/action", self.path)
        if a:
            def action():
                b = self._body()
                return support.act(targets.get(), a.group(1), str(b.get("action", "")), b.get("body"), b.get("reason"),
                                   b.get("reject_code"), b.get("review_seconds"))
            return self._run(action)
        m = re.fullmatch(r"/api/targets/([\w.-]+)/test", self.path)
        if m:
            return self._run(lambda: test(targets.get(m.group(1))))
        if self.path == "/api/export":
            def run_export():
                t = targets.get()
                status = test(t)
                if not status["ready"]:
                    missing = ", ".join(k for k, v in status["gold"].items() if not v)
                    raise targets.TargetError(f"gold layer not built in {t.name} (missing {missing})")
                return {"ok": True, "meta": export_gold.export(t)}
            return self._run(run_export)
        self._send(404, {"ok": False, "error": "not found"})

    def log_message(self, fmt: str, *args) -> None:
        print(f"{self.command} {self.path} -> {args[1] if len(args) > 1 else ''}")


if __name__ == "__main__":
    print(f"Customer Care API on http://{HOST}:{PORT}  (active target: {targets.active_name()})")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
