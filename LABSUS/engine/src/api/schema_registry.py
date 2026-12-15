"""单一真源参数注册表 (Backend Python Reader)。

直接解析前端单一真源 `web/js/01b-param-schema.js` 内嵌的 `@schema-json` JSON 块，
与前端 UI、AI 校验与 ConfigStore 共享同一份上下界及变量映射，消除前后端阈值漂移。
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

_LABSUS_ROOT = Path(__file__).resolve().parents[3]
_SCHEMA_JS_PATH = _LABSUS_ROOT / "web" / "js" / "01b-param-schema.js"
_JSON_BLOCK_RE = re.compile(r"/\*@schema-json\*/\s*(\{.*?\})\s*/\*@/schema-json\*/", re.DOTALL)


@lru_cache(maxsize=1)
def load_param_registry() -> dict[str, Any]:
    """加载并缓存单一真源参数注册表 JSON。"""
    src = _SCHEMA_JS_PATH.read_text(encoding="utf-8")
    m = _JSON_BLOCK_RE.search(src)
    if not m:
        raise RuntimeError(f"Failed to locate @schema-json block in {_SCHEMA_JS_PATH}")
    return json.loads(m.group(1))


@lru_cache(maxsize=1)
def get_backend_chassis_vars() -> dict[str, tuple[str, str, float, float]]:
    """展开注册表中的后端优化变量为 `(scope, field_key, lo, hi)` 元组表。"""
    reg = load_param_registry()
    out: dict[str, tuple[str, str, float, float]] = {}
    for item in reg.get("parameters", []):
        bvar_tpl = item.get("backendVar")
        bfield = item.get("backendField")
        if not bvar_tpl or not bfield:
            continue
        axles = item.get("axles") or [None]
        bmap = item.get("boundsByAxis") or {}
        base_bounds = item.get("bounds")
        for ax in axles:
            bvar = bvar_tpl.replace("{axis}", ax) if ax else bvar_tpl
            bounds = bmap.get(ax) if ax and ax in bmap else base_bounds
            if not bounds or len(bounds) < 2:
                continue
            scope = item.get("backendScope") or ax or "vehicle"
            out[bvar] = (str(scope), str(bfield), float(bounds[0]), float(bounds[1]))
    return out


@lru_cache(maxsize=1)
def get_ai_bounds() -> dict[str, list[float]]:
    """生成与前端 `PARAM_SCHEMA.getAiPolicy().bounds` 完全对齐的 AI 参数上下界。"""
    reg = load_param_registry()
    bounds: dict[str, list[float]] = {}
    for item in reg.get("parameters", []):
        ai_cfg = item.get("ai") or {}
        ai_path_tpl = item.get("aiPath")
        if not ai_cfg.get("editable") or not ai_path_tpl:
            continue
        axles = item.get("axles") or [None]
        ai_bmap = item.get("aiBoundsByAxis") or item.get("boundsByAxis") or {}
        base_bounds = item.get("aiBounds") or item.get("bounds")
        group = item.get("aiBoundGroup")
        for ax in axles:
            ai_path = ai_path_tpl.replace("{axis}", ax) if ax else ai_path_tpl
            b = ai_bmap.get(ax) if ax and ax in ai_bmap else base_bounds
            if not b or len(b) < 2:
                continue
            key = group if group else ai_path
            if key not in bounds:
                bounds[key] = [float(b[0]), float(b[1])]
    hp_bounds = (reg.get("aiPolicy") or {}).get("hardpointBoundsMm")
    if hp_bounds and len(hp_bounds) >= 2:
        bounds["hardpoints"] = [float(hp_bounds[0]), float(hp_bounds[1])]
    return bounds


@lru_cache(maxsize=1)
def get_coordinate_convention() -> dict[str, str]:
    """读取与前端 `PARAM_SCHEMA.getCoordinateConvention()` 同源的生产坐标约定。"""
    reg = load_param_registry()
    raw = reg.get("coordinateConvention") or {}
    return {str(k): str(v) for k, v in raw.items()}
