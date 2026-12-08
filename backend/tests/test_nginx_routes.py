"""Setiap route backend harus diteruskan nginx; yang tidak punya location jatuh ke `location /api/ { return 404; }`."""

import re
from pathlib import Path

from route_guard import iter_routes

CONF = Path(__file__).resolve().parents[2] / "deploy" / "nginx" / "japri.conf"


def test_setiap_route_backend_punya_location_nginx(app):
    found = re.findall(r"^\s*location\s+(=|\^~)?\s*(/api/\S*)\s*\{", CONF.read_text(encoding="utf-8"), re.MULTILINE)
    exact = {path for kind, path in found if kind == "="}
    prefixes = tuple(path for kind, path in found if kind != "=" and path != "/api/")
    missing = [path for path, _, _ in iter_routes(app) if path not in exact and not path.startswith(prefixes)]
    assert missing == []
