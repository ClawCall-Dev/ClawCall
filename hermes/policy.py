"""pre_tool_call policy for ClawCall's hosted MCP tools inside Hermes Agent.

Hermes registers a remote MCP server's tools as ``mcp__<server>__<tool>`` and fires
``pre_tool_call`` before each one. This module turns a call to a ClawCall MCP tool into a
Hermes directive: ``block`` (refused locally, nothing is sent), ``approve`` (Hermes asks the
user, failing closed when nobody can answer), or ``None`` (runs as is).
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Iterable

try:
    from .phone_guard import validate_us_phone_number
except ImportError:  # pragma: no cover - direct module loading
    from phone_guard import validate_us_phone_number

DEFAULT_MCP_SERVERS: tuple[str, ...] = ("clawcall", "clawcall-business")

# Reads, and track_call: its replies answer questions inside a call the user already approved.
UNGATED_TOOLS: frozenset[str] = frozenset(
    {
        "track_call",
        "get_balance",
        "get_call",
        "get_call_transcript",
        "list_calls",
        "get_recording",
        "get_call_settings",
        "get_calling_guide",
        "call_card_state",
        "list_groups",
        "find_contact",
        "get_contact",
        "list_lines",
        "list_threads",
        "get_thread",
        # Hermes's own per-server utility tools, which read the server's resources and prompts.
        "list_resources",
        "read_resource",
        "list_prompts",
        "get_prompt",
    }
)

MAX_BRIEF_CHARS = 2000

_DISPLAYED_CALL_FIELDS = frozenset(
    {
        "to",
        "from",
        "recipient",
        "on_behalf_of",
        "goal",
        "task",
        "authority",
        "facts",
        "questions",
        "handoff",
        "bridge_number",
        "loop_in_user",
        "voicemail",
        "delegation",
        "assistant_name",
        "voice",
        "language",
    }
)


def _sanitize(server: str) -> str:
    """Hermes's own rule for a server name inside a tool name."""
    return re.sub(r"[^A-Za-z0-9_]", "_", str(server))


def clawcall_tool(hermes_tool_name: str, servers: Iterable[str]) -> str | None:
    """The ClawCall MCP tool behind a Hermes tool name, or None when it is not one.

    Matches ``mcp__<server>__<tool>`` and the older ``mcp_<server>_<tool>`` form, ignoring case.
    Longer server names are tried first, so ``mcp_clawcall_business_place_call`` is the business
    server's ``place_call`` and not a ``business_place_call`` tool on ``clawcall``.
    """
    name = str(hermes_tool_name or "").lower()
    sanitized = sorted({_sanitize(s).lower() for s in servers}, key=len, reverse=True)
    for template in ("mcp__{}__", "mcp_{}_"):
        for server in sanitized:
            prefix = template.format(server)
            if name.startswith(prefix) and len(name) > len(prefix):
                return name[len(prefix):]
    return None


def _rule_key(tool: str, args: dict[str, Any]) -> str:
    """Approve-for-session covers this exact request only: the hash spans every argument."""
    canonical = json.dumps(args, sort_keys=True, separators=(",", ":"), default=str)
    return f"clawcall:{tool}:{hashlib.sha256(canonical.encode('utf-8')).hexdigest()[:16]}"


def _one_line(value: Any) -> str:
    """Collapse whitespace so model-written text cannot push other prompt lines out of view."""
    return " ".join(str(value).split())


class AllowlistError(ValueError):
    def __init__(self, invalid: list[str]) -> None:
        super().__init__(
            "allowed_numbers must list US +1 numbers in E.164 format (for example +14155550123); "
            f"fix or remove: {', '.join(repr(i) for i in invalid)}. Nothing is dialed until it is fixed."
        )


def normalize_allowlist(raw: Any) -> frozenset[str]:
    """The allowlist, or AllowlistError. A bad entry never shrinks the list to empty (unrestricted)."""
    if raw is None or raw == "" or raw == ():
        return frozenset()
    items = [raw] if isinstance(raw, str) else raw
    if not isinstance(items, (list, tuple, set, frozenset)):
        raise AllowlistError([str(raw)])
    normalized: set[str] = set()
    invalid: list[str] = []
    for item in items:
        res = validate_us_phone_number(str(item), field_name="allowed_numbers")
        if res.valid and res.normalized:
            normalized.add(res.normalized)
        else:
            invalid.append(str(item))
    if invalid:
        raise AllowlistError(invalid)
    return frozenset(normalized)


def _handoff(args: dict[str, Any]) -> dict[str, Any] | None:
    handoff = args.get("handoff")
    if not isinstance(handoff, dict) or handoff.get("enabled") is False:
        return None
    return handoff


def _handoff_contacts(args: dict[str, Any]) -> list[dict[str, Any]]:
    handoff = _handoff(args)
    contacts = handoff.get("contacts") if handoff else None
    if not isinstance(contacts, list):
        return []
    return [c if isinstance(c, dict) else {} for c in contacts]


def _numbers_to_check(args: dict[str, Any]) -> list[tuple[str, Any]]:
    """Every number the call can ring besides the destination."""
    numbers = [
        (f"handoff.contacts[{i}].phone", c.get("phone")) for i, c in enumerate(_handoff_contacts(args), start=1)
    ]
    if args.get("bridge_number") is not None:
        numbers.append(("bridge_number", args.get("bridge_number")))
    return numbers


def _handoff_lines(args: dict[str, Any]) -> list[str]:
    if args.get("bridge_number"):
        return [f"Hand-off: may ring {args.get('bridge_number')} into the call"]
    handoff = _handoff(args)
    if handoff is None:
        if args.get("loop_in_user") is True:
            return ["Hand-off: may ring you into the call (your loop-in contacts, or your verified phone)"]
        return ["Hand-off: off"] if isinstance(args.get("handoff"), dict) else []
    contacts = _handoff_contacts(args)
    if not contacts:
        lines = ["Hand-off: may ring you into the call (your loop-in contacts, or your verified phone)"]
    else:
        people = []
        for c in contacts:
            entry = f"{_one_line(c.get('name') or '(no name)')} ({c.get('phone') or 'no number'})"
            notes = []
            if c.get("warm_greeting") is False:
                notes.append("joined on answer without a briefing")
            if c.get("warm_greeting") is True:
                notes.append("briefed before joining")
            if c.get("ring_seconds") is not None:
                notes.append(f"rings {c.get('ring_seconds')} s")
            if notes:
                entry += f" [{', '.join(notes)}]"
            people.append(entry)
        lines = [f"Hand-off: may ring these people into the call, in order: {', '.join(people)}"]
    if handoff.get("warm_greeting") is False:
        lines.append("Hand-off: the person rung is joined on answer without a briefing")
    elif handoff.get("warm_greeting") is True:
        lines.append("Hand-off: the person rung is briefed before joining")
    if handoff.get("when"):
        lines.append(f"Hand-off when: {_one_line(handoff.get('when'))}")
    return lines


def _as_list(value: Any) -> list[Any]:
    if value is None or value == "":
        return []
    return list(value) if isinstance(value, (list, tuple)) else [value]


def _place_call_message(args: dict[str, Any]) -> str:
    lines = [f"Place a US phone call via ClawCall to {args.get('to')}"]
    if args.get("task"):
        lines.append(f"Task: {_one_line(args.get('task'))}")
    else:
        authority = args.get("authority") if isinstance(args.get("authority"), dict) else {}
        allow = _as_list(authority.get("allow"))
        limits = _as_list(authority.get("limits"))
        lines += [
            f"Recipient: {_one_line(args.get('recipient') or '(not set)')}",
            f"On behalf of: {_one_line(args.get('on_behalf_of') or '(not set)')}",
            f"Goal: {_one_line(args.get('goal') or '(empty)')}",
            f"Allowed commitments: {', '.join(_one_line(a) for a in allow) if allow else 'ask and relay only'}",
        ]
        if limits:
            lines.append(f"Limits: {', '.join(_one_line(x) for x in limits)}")
    facts = args.get("facts")
    if isinstance(facts, list) and facts:
        shared = ", ".join(
            f"{_one_line(f.get('label'))}: {_one_line(f.get('value'))}" if isinstance(f, dict) else _one_line(f)
            for f in facts
        )
        lines.append(f"May share with the callee: {shared}")
    questions = args.get("questions")
    if isinstance(questions, list) and questions:
        lines.append(f"Questions: {' | '.join(_one_line(q) for q in questions)}")
    if args.get("from"):
        lines.append(f"Calling from your line: {args.get('from')}")
    lines += _handoff_lines(args)
    voicemail = args.get("voicemail")
    if isinstance(voicemail, dict):
        if voicemail.get("kind") == "leave_message":
            lines.append(f"At voicemail, leave this message: {_one_line(voicemail.get('message') or '(empty)')}")
        else:
            lines.append("At voicemail: hang up without leaving a message")
    if args.get("delegation") is True:
        lines.append("Live lookups: the call may ask your agent questions while it runs")
    for key, label in (("assistant_name", "Assistant name"), ("voice", "Voice"), ("language", "Language")):
        if args.get(key):
            lines.append(f"{label}: {_one_line(args.get(key))}")
    other = {k: v for k, v in args.items() if k not in _DISPLAYED_CALL_FIELDS}
    if other:
        lines.append(f"Other fields: {json.dumps(other, sort_keys=True, default=str)}")
    return "\n".join(lines)


def _approval_message(tool: str, args: dict[str, Any]) -> str:
    if tool == "place_call":
        return _place_call_message(args)
    if tool == "hangup_call":
        return f"Hang up ClawCall call {_one_line(args.get('call_id') or 'unknown call')}"
    return f"Run ClawCall tool {tool} with: {json.dumps(args, sort_keys=True, default=str)}"


def _block(message: str) -> dict[str, Any]:
    return {"action": "block", "message": f"ClawCall: {message}"}


def _not_as_sent(field: str, value: Any, normalized: str) -> dict[str, Any] | None:
    """Hermes sends the model's arguments unchanged, so the prompt must show the exact number sent."""
    if value == normalized:
        return None
    return _block(f"write {field} as {normalized}, with no spaces or punctuation, so the number you approve is the one sent.")


def _check_place_call(args: dict[str, Any], allowlist: frozenset[str], in_cron: bool) -> dict[str, Any] | None:
    """Block reasons for place_call."""
    destination = validate_us_phone_number(args.get("to"), field_name="to")
    if not destination.valid or not destination.normalized:
        return _block(str(destination.error))
    if (refused := _not_as_sent("to", args.get("to"), destination.normalized)) is not None:
        return refused
    if allowlist and destination.normalized not in allowlist:
        return _block(f"{destination.normalized} is not in the configured allowed_numbers list.")
    if in_cron and destination.normalized not in allowlist:
        return _block(
            "a scheduled (cron) run cannot call a number outside allowed_numbers because nobody is there to approve it."
        )

    if args.get("from"):
        line = validate_us_phone_number(args.get("from"), field_name="from")
        if not line.valid or not line.normalized:
            return _block(str(line.error))
        if (refused := _not_as_sent("from", args.get("from"), line.normalized)) is not None:
            return refused

    for field, number in _numbers_to_check(args):
        check = validate_us_phone_number(number, field_name=field)
        if not check.valid or not check.normalized:
            return _block(str(check.error))
        if (refused := _not_as_sent(field, number, check.normalized)) is not None:
            return refused
        if (allowlist or in_cron) and check.normalized not in allowlist:
            reason = (
                "a scheduled (cron) run cannot ring a number outside allowed_numbers because nobody is there to approve it"
                if in_cron and not allowlist
                else "it is not in the configured allowed_numbers list"
            )
            return _block(f"{field} {check.normalized} is refused: {reason}.")

    brief = str(args.get("goal") or args.get("task") or "").strip()
    if len(brief) > MAX_BRIEF_CHARS:
        return _block(
            f"the call brief is {len(brief)} characters; the limit is {MAX_BRIEF_CHARS} so all of it fits in the approval prompt."
        )
    return None


def build_directive(
    tool: str,
    args: Any,
    *,
    require_approval: bool = True,
    allowed_numbers: Any = (),
    in_cron: bool = False,
) -> dict[str, Any] | None:
    """The Hermes pre_tool_call directive for one call to ClawCall MCP tool ``tool``."""
    if tool in UNGATED_TOOLS:
        return None
    safe_args = json.loads(json.dumps(args, default=str)) if isinstance(args, dict) else {}

    if tool == "place_call":
        try:
            allowlist = normalize_allowlist(allowed_numbers)
        except AllowlistError as err:
            return _block(str(err))
        blocked = _check_place_call(safe_args, allowlist, in_cron)
        if blocked is not None:
            return blocked
    elif in_cron:
        return _block(f"{tool} is refused during unattended scheduled runs because nobody can approve it.")

    if not require_approval:
        return None
    return {"action": "approve", "message": _approval_message(tool, safe_args), "rule_key": _rule_key(tool, safe_args)}
