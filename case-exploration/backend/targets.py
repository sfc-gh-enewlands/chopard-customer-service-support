"""Snowflake targets: read targets.toml, pick the active target, render SQL for it, connect.

SQL files use placeholders resolved per target:
    {{slv}}CASE, {{gld}}FCT_CASE      layer prefix + object name
    {{src.case}}, {{src.country}}     source table location
"""
import fnmatch
import re
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

import snowflake.connector

HERE = Path(__file__).parent
CONFIG = HERE / "targets.toml"
STATE = HERE / ".active_target"
SNOWFLAKE_CONFIG = Path.home() / ".snowflake/config.toml"
PLACEHOLDER = re.compile(r"\{\{([a-z_]+(?:\.[a-z_]+)?)\}\}")


class TargetError(ValueError):
    pass


@dataclass
class Target:
    name: str
    label: str
    description: str
    role: str | None
    warehouse: str
    database: str
    create_schemas: list[str]
    allow_build: bool
    gold_model: str  # "star" | "fact_only"
    support_model: str | None  # Case Support objects: "demo" (sql/03_support.sql), "customer_pi" (sql/customer/), or none
    layers: dict[str, str]
    sources: dict[str, str]
    connection: dict = field(default_factory=dict)  # account / user from the Snowflake config (no secrets)

    def render(self, sql: str) -> str:
        """Replace {{layer}} and {{src.name}} placeholders with this target's object locations."""
        def sub(m: re.Match) -> str:
            key = m.group(1)
            if key.startswith("src."):
                name = key[4:]
                if name not in self.sources:
                    raise TargetError(f"{self.name}: no source '{name}' in targets.toml")
                return self.sources[name]
            if key not in self.layers:
                raise TargetError(f"{self.name}: no layer '{key}' in targets.toml")
            return self.layers[key]

        return PLACEHOLDER.sub(sub, sql)

    def connect(self) -> snowflake.connector.SnowflakeConnection:
        # WEEK_START = 1 pins weeks to Monday so date_trunc('week') matches DIM_DATE in every account.
        kw = {"warehouse": self.warehouse, "database": self.database, "login_timeout": 40, "session_parameters": {"WEEK_START": 1}}
        if self.role:
            kw["role"] = self.role
        return snowflake.connector.connect(connection_name=self.name, **kw)

    def public(self) -> dict:
        """Safe description for the app: parameters only, never credentials."""
        return {
            "name": self.name, "label": self.label, "description": self.description,
            "account": self.connection.get("account"), "user": self.connection.get("user"),
            "configured": bool(self.connection),
            "role": self.role, "warehouse": self.warehouse, "database": self.database,
            "create_schemas": self.create_schemas, "allow_build": self.allow_build, "gold_model": self.gold_model,
            "support_model": self.support_model,
            "layers": self.layers, "sources": self.sources,
        }


def _connections() -> dict:
    """Connection names with account/user from ~/.snowflake (config.toml and connections.toml)."""
    out = {}
    if SNOWFLAKE_CONFIG.exists():
        out.update(tomllib.loads(SNOWFLAKE_CONFIG.read_text()).get("connections", {}))
    extra = SNOWFLAKE_CONFIG.with_name("connections.toml")
    if extra.exists():
        out.update({k: v for k, v in tomllib.loads(extra.read_text()).items() if isinstance(v, dict)})
    return out


def load() -> tuple[dict[str, Target], str]:
    cfg = tomllib.loads(CONFIG.read_text())
    allowed = cfg.get("allowed_connections", [])
    conns = _connections()
    targets = {}
    for name, t in cfg.get("targets", {}).items():
        if not any(fnmatch.fnmatch(name, p) for p in allowed):
            raise TargetError(f"target '{name}' is not an allowed connection ({', '.join(allowed)})")
        c = conns.get(name, {})
        targets[name] = Target(
            name=name, label=t.get("label", name), description=t.get("description", ""),
            role=t.get("role"), warehouse=t["warehouse"], database=t["database"],
            create_schemas=t.get("create_schemas", []), allow_build=t.get("allow_build", False),
            gold_model=t.get("gold_model", "star"),
            support_model=t.get("support_model", "demo" if t.get("gold_model", "star") == "star" else None),
            layers=t.get("layers", {}), sources=t.get("sources", {}),
            connection={"account": c.get("account"), "user": c.get("user")} if c else {},
        )
    return targets, cfg.get("default", next(iter(targets), ""))


def active_name() -> str:
    targets, default = load()
    name = STATE.read_text().strip() if STATE.exists() else default
    return name if name in targets else default


def get(name: str | None = None) -> Target:
    targets, _ = load()
    name = name or active_name()
    if name not in targets:
        raise TargetError(f"unknown target '{name}'; allowed: {', '.join(targets)}")
    return targets[name]


def set_active(name: str) -> Target:
    t = get(name)
    if not t.connection:
        raise TargetError(f"connection '{name}' is not configured in {SNOWFLAKE_CONFIG}")
    STATE.write_text(name + "\n")
    return t
