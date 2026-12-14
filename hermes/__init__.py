"""ClawCall plugin for Hermes Agent.

ClawCall's tools come from its hosted MCP server (https://api.clawcall.dev/mcp, OAuth 2.1),
configured under ``mcp_servers`` in Hermes. This plugin adds no tools and holds no
credentials. It registers a ``pre_tool_call`` hook that puts those MCP tools behind local
checks and Hermes's approval prompt, and the ``clawcall`` skill that teaches the call loop.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

try:
    from .policy import DEFAULT_MCP_SERVERS, build_directive, clawcall_tool
except ImportError:  # pragma: no cover - direct module loading by the Hermes plugin loader
    from policy import DEFAULT_MCP_SERVERS, build_directive, clawcall_tool

PLUGIN_NAME = "clawcall"
PLUGIN_VERSION = "2.0.0"
MCP_URL = "https://api.clawcall.dev/mcp"


def _in_cron(ctx: Any) -> bool:
    lookup = getattr(ctx, "current_cron_execution", None)
    if not callable(lookup):
        return False
    try:
        return lookup() is not None
    except Exception:
        # An execution context we cannot read is treated as unattended: fail closed.
        return True


def _servers(raw: Any) -> tuple[str, ...]:
    if isinstance(raw, str) and raw.strip():
        return (raw.strip(),)
    if isinstance(raw, (list, tuple)):
        names = tuple(str(s).strip() for s in raw if str(s).strip())
        if names:
            return names
    # An empty or unreadable setting never turns the checks off.
    return DEFAULT_MCP_SERVERS


def register(ctx: Any) -> None:
    """Hermes entry point: the pre_tool_call hook over ClawCall's MCP tools, and the skill."""
    get_config = getattr(ctx, "get_config", None)
    if not callable(get_config):
        get_config = lambda key, default=None: default  # noqa: E731

    def pre_tool_call(tool_name: str = "", args: dict[str, Any] | None = None, **_: Any) -> dict[str, Any] | None:
        tool = clawcall_tool(tool_name, _servers(get_config("mcp_servers", list(DEFAULT_MCP_SERVERS))))
        if tool is None:
            return None
        require_approval = get_config("require_approval", True)
        return build_directive(
            tool,
            args,
            require_approval=True if require_approval is None else bool(require_approval),
            allowed_numbers=get_config("allowed_numbers", []),
            in_cron=_in_cron(ctx),
        )

    ctx.register_hook("pre_tool_call", pre_tool_call)
    ctx.register_skill(PLUGIN_NAME, Path(__file__).parent / "skills" / "clawcall" / "SKILL.md")
