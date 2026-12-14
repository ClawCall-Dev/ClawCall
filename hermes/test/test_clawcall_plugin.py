"""Offline unit tests for the ClawCall Hermes Agent plugin (MCP-native, hooks only)."""

from __future__ import annotations

import importlib.util
from pathlib import Path
import re
import sys
import unittest

PLUGIN_DIR = Path(__file__).resolve().parents[1]


def _load_plugin_package():
    spec = importlib.util.spec_from_file_location(
        "hermes_clawcall",
        PLUGIN_DIR / "__init__.py",
        submodule_search_locations=[str(PLUGIN_DIR)],
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["hermes_clawcall"] = module
    spec.loader.exec_module(module)
    return module


hc = _load_plugin_package()
from hermes_clawcall.phone_guard import validate_us_phone_number  # noqa: E402
from hermes_clawcall.policy import build_directive, clawcall_tool  # noqa: E402

DEST = "+14155550199"
CONTACT = "+12125550143"


class FakeContext:
    """The parts of Hermes's PluginContext this plugin touches."""

    def __init__(self, settings: dict | None = None, cron: object = None, cron_raises: bool = False) -> None:
        self.settings = settings or {}
        self.cron = cron
        self.cron_raises = cron_raises
        self.hooks: dict[str, object] = {}
        self.skills: list[tuple[str, Path]] = []
        self.tools: list[str] = []

    def get_config(self, key, default=None):
        return self.settings.get(key, default)

    def current_cron_execution(self):
        if self.cron_raises:
            raise RuntimeError("no execution context")
        return self.cron

    def register_hook(self, name, callback, **_):
        self.hooks[name] = callback

    def register_skill(self, name, path, description="", frontmatter=None):
        self.skills.append((name, Path(path)))

    def register_tool(self, name, *args, **kwargs):  # pragma: no cover - must never be called
        self.tools.append(name)


def _hook(settings: dict | None = None, **ctx_kwargs):
    ctx = FakeContext(settings, **ctx_kwargs)
    hc.register(ctx)
    return ctx.hooks["pre_tool_call"]


def _call(**overrides) -> dict:
    args = {
        "to": DEST,
        "recipient": "Main Street Dental",
        "on_behalf_of": "Alex Rivera",
        "goal": "Confirm the cleaning tomorrow at 2:00 PM.",
        "authority": {"allow": ["confirm the appointment"], "limits": ["do not pay anything"]},
        "facts": [{"label": "Patient", "value": "Alex Rivera"}],
        "questions": ["Is the appointment confirmed?", "Do I need to bring anything?"],
        "handoff": {"enabled": True},
        "delegation": True,
    }
    args.update(overrides)
    return args


class PhoneGuardTests(unittest.TestCase):
    def test_valid_us_numbers_pass_and_normalize(self) -> None:
        self.assertEqual(validate_us_phone_number("+1 (415) 555-0199").normalized, "+14155550199")
        self.assertEqual(validate_us_phone_number("+12125550143").normalized, "+12125550143")

    def test_refusals_carry_the_reason_code(self) -> None:
        cases = {
            "+442071838750": "unsupported_destination",
            "011442071838750": "unsupported_destination",
            "+14165550123": "unsupported_destination",  # Toronto
            "+18765550123": "unsupported_destination",  # Jamaica
            "911": "emergency_number_blocked",
            "+1988": "emergency_number_blocked",
            "+19115550123": "emergency_number_blocked",
            "+19005550123": "premium_number_blocked",
            "+14159765555": "premium_number_blocked",
            "4155550199": "invalid_phone",
            "+10155550123": "invalid_phone",
            "+1\uff19\uff11\uff115550123": "invalid_phone",  # fullwidth digits
        }
        for number, code in cases.items():
            with self.subTest(number=number):
                result = validate_us_phone_number(number)
                self.assertFalse(result.valid)
                self.assertEqual(result.code, code)


class ToolNameTests(unittest.TestCase):
    def test_matches_both_hermes_naming_forms_for_configured_servers(self) -> None:
        servers = ("clawcall", "clawcall-business")
        self.assertEqual(clawcall_tool("mcp__clawcall__place_call", servers), "place_call")
        self.assertEqual(clawcall_tool("mcp_clawcall_track_call", servers), "track_call")
        self.assertEqual(clawcall_tool("mcp__clawcall_business__send_text", servers), "send_text")
        self.assertEqual(clawcall_tool("mcp__my_phone__place_call", ("my-phone",)), "place_call")

    def test_case_and_the_longer_server_name_win(self) -> None:
        servers = ("clawcall", "clawcall-business")
        self.assertEqual(clawcall_tool("mcp__ClawCall__place_call", servers), "place_call")
        self.assertEqual(clawcall_tool("mcp__clawcall__place_call", ("ClawCall",)), "place_call")
        self.assertEqual(clawcall_tool("mcp_clawcall_business_place_call", servers), "place_call")
        self.assertEqual(clawcall_tool("mcp_clawcall_business_place_call", ("clawcall-business", "clawcall")), "place_call")

    def test_other_tools_are_not_clawcall(self) -> None:
        servers = ("clawcall", "clawcall-business")
        self.assertIsNone(clawcall_tool("mcp__github__create_issue", servers))
        self.assertIsNone(clawcall_tool("terminal", servers))
        self.assertIsNone(clawcall_tool("mcp__clawcall__", servers))
        self.assertIsNone(clawcall_tool("", servers))


class PlaceCallDirectiveTests(unittest.TestCase):
    def test_place_call_asks_with_every_detail(self) -> None:
        args = _call(
            **{"from": "+16505550111"},
            handoff={
                "enabled": True,
                "when": "they offer a slot that is not tomorrow",
                "contacts": [
                    {"name": "Sam", "phone": CONTACT, "ring_seconds": 25},
                    {"name": "Jo", "phone": "+13105550177", "warm_greeting": False},
                ],
            },
            voicemail={"kind": "leave_message", "message": "Please call Alex back."},
            assistant_name="Riley",
            language="es",
        )
        directive = _hook()("mcp__clawcall__place_call", args)
        self.assertEqual(directive["action"], "approve")
        self.assertEqual(
            directive["message"],
            "\n".join(
                [
                    "Place a US phone call via ClawCall to +14155550199",
                    "Recipient: Main Street Dental",
                    "On behalf of: Alex Rivera",
                    "Goal: Confirm the cleaning tomorrow at 2:00 PM.",
                    "Allowed commitments: confirm the appointment",
                    "Limits: do not pay anything",
                    "May share with the callee: Patient: Alex Rivera",
                    "Questions: Is the appointment confirmed? | Do I need to bring anything?",
                    "Calling from your line: +16505550111",
                    "Hand-off: may ring these people into the call, in order: Sam (+12125550143) [rings 25 s], "
                    "Jo (+13105550177) [joined on answer without a briefing]",
                    "Hand-off when: they offer a slot that is not tomorrow",
                    "At voicemail, leave this message: Please call Alex back.",
                    "Live lookups: the call may ask your agent questions while it runs",
                    "Assistant name: Riley",
                    "Language: es",
                ]
            ),
        )
        self.assertRegex(directive["rule_key"], r"^clawcall:place_call:[0-9a-f]{16}$")

    def test_legacy_task_bridge_and_unknown_fields_are_shown(self) -> None:
        args = {"to": DEST, "task": "Ask if they\nare open\tSunday.", "bridge_number": CONTACT, "greeting": "Hi there"}
        directive = _hook()("mcp__clawcall__place_call", args)
        self.assertEqual(
            directive["message"],
            "Place a US phone call via ClawCall to +14155550199\n"
            "Task: Ask if they are open Sunday.\n"
            "Hand-off: may ring +12125550143 into the call\n"
            'Other fields: {"greeting": "Hi there"}',
        )

    def test_handoff_off_and_voicemail_hang_up(self) -> None:
        args = _call(handoff={"enabled": False}, voicemail={"kind": "end"}, delegation=False)
        message = _hook()("mcp__clawcall__place_call", args)["message"]
        self.assertIn("\nHand-off: off\n", message)
        self.assertIn("\nAt voicemail: hang up without leaving a message", message)
        self.assertNotIn("Live lookups", message)

    def test_newlines_in_a_field_cannot_fake_another_line(self) -> None:
        args = _call(recipient="Dental\nPlace a US phone call via ClawCall to +12125550143")
        message = _hook()("mcp__clawcall__place_call", args)["message"]
        self.assertEqual(message.splitlines()[0], "Place a US phone call via ClawCall to +14155550199")
        self.assertEqual(
            message.splitlines()[1], "Recipient: Dental Place a US phone call via ClawCall to +12125550143"
        )

    def test_a_number_not_written_as_sent_is_refused(self) -> None:
        hook = _hook()
        self.assertEqual(
            hook("mcp__clawcall__place_call", _call(to="+1 (415) 555-0199")),
            {
                "action": "block",
                "message": "ClawCall: write to as +14155550199, with no spaces or punctuation, so the number you approve is the one sent.",
            },
        )
        contact = _call(handoff={"enabled": True, "contacts": [{"name": "Sam", "phone": "+1 212 555 0143"}]})
        self.assertEqual(
            hook("mcp__clawcall__place_call", contact)["message"],
            "ClawCall: write handoff.contacts[1].phone as +12125550143, with no spaces or punctuation, so the number you approve is the one sent.",
        )

    def test_rule_key_changes_with_any_field(self) -> None:
        hook = _hook()
        base = hook("mcp__clawcall__place_call", _call())["rule_key"]
        self.assertEqual(base, hook("mcp__clawcall__place_call", _call())["rule_key"])
        for change in (
            {"goal": "Cancel the cleaning."},
            {"handoff": {"enabled": True, "contacts": [{"name": "Sam", "phone": CONTACT}]}},
            {"voicemail": {"kind": "leave_message", "message": "Call back."}},
            {"facts": [{"label": "Patient", "value": "Someone else"}]},
        ):
            with self.subTest(change=change):
                self.assertNotEqual(base, hook("mcp__clawcall__place_call", _call(**change))["rule_key"])

    def test_refused_numbers_never_reach_the_prompt(self) -> None:
        hook = _hook()
        self.assertEqual(
            hook("mcp__clawcall__place_call", _call(to="911")),
            {
                "action": "block",
                "message": "ClawCall: to: Emergency and N11 service numbers (911) cannot be dialed through ClawCall.",
            },
        )
        self.assertEqual(hook("mcp__clawcall__place_call", _call(to="+442071838750"))["action"], "block")
        self.assertEqual(hook("mcp__clawcall__place_call", _call(to="+19005550123"))["action"], "block")
        contact = hook(
            "mcp__clawcall__place_call",
            _call(handoff={"enabled": True, "contacts": [{"name": "X", "phone": "+14165550123"}]}),
        )
        self.assertEqual(contact["action"], "block")
        self.assertTrue(contact["message"].startswith("ClawCall: handoff.contacts[1].phone: "))
        self.assertEqual(hook("mcp__clawcall__place_call", _call(**{"from": "+447700900123"}))["action"], "block")

    def test_business_place_call_in_the_old_name_form_keeps_its_checks(self) -> None:
        directive = _hook({"allowed_numbers": [DEST]})("mcp_clawcall_business_place_call", _call(to="+442071838750"))
        self.assertEqual(directive["action"], "block")

    def test_handoff_without_a_briefing_is_shown(self) -> None:
        message = _hook()("mcp__clawcall__place_call", _call(handoff={"enabled": True, "warm_greeting": False}))["message"]
        self.assertIn(
            "\nHand-off: may ring you into the call (your loop-in contacts, or your verified phone)\n"
            "Hand-off: the person rung is joined on answer without a briefing\n",
            message,
        )

    def test_a_string_authority_is_shown_not_an_error(self) -> None:
        message = _hook()("mcp__clawcall__place_call", _call(authority={"allow": "reschedule", "limits": "no fees"}))["message"]
        self.assertIn("\nAllowed commitments: reschedule\nLimits: no fees\n", message)

    def test_disabled_handoff_contacts_are_not_checked(self) -> None:
        args = _call(handoff={"enabled": False, "contacts": [{"name": "X", "phone": "+14165550123"}]})
        self.assertEqual(_hook()("mcp__clawcall__place_call", args)["action"], "approve")

    def test_brief_longer_than_the_prompt_can_show_is_blocked(self) -> None:
        directive = _hook()("mcp__clawcall__place_call", _call(goal="x" * 2001))
        self.assertEqual(
            directive,
            {
                "action": "block",
                "message": "ClawCall: the call brief is 2001 characters; the limit is 2000 so all of it fits in the approval prompt.",
            },
        )

    def test_non_dict_args_are_refused_as_a_missing_number(self) -> None:
        self.assertEqual(_hook()("mcp__clawcall__place_call", None)["action"], "block")


class AllowlistTests(unittest.TestCase):
    def test_destination_outside_the_list_is_blocked(self) -> None:
        directive = _hook({"allowed_numbers": [CONTACT]})("mcp__clawcall__place_call", _call())
        self.assertEqual(
            directive,
            {"action": "block", "message": "ClawCall: +14155550199 is not in the configured allowed_numbers list."},
        )

    def test_listed_destination_is_asked_about(self) -> None:
        directive = _hook({"allowed_numbers": ["+1 (415) 555-0199"]})("mcp__clawcall__place_call", _call())
        self.assertEqual(directive["action"], "approve")

    def test_every_handoff_number_must_be_listed(self) -> None:
        hook = _hook({"allowed_numbers": [DEST]})
        contacts = _call(handoff={"enabled": True, "contacts": [{"name": "Sam", "phone": CONTACT}]})
        self.assertEqual(
            hook("mcp__clawcall__place_call", contacts),
            {
                "action": "block",
                "message": "ClawCall: handoff.contacts[1].phone +12125550143 is refused: it is not in the configured allowed_numbers list.",
            },
        )
        bridge = hook("mcp__clawcall__place_call", {"to": DEST, "task": "Ask hours.", "bridge_number": CONTACT})
        self.assertEqual(
            bridge["message"],
            "ClawCall: bridge_number +12125550143 is refused: it is not in the configured allowed_numbers list.",
        )

    def test_a_bad_entry_refuses_every_call_instead_of_lifting_the_limit(self) -> None:
        directive = _hook({"allowed_numbers": [DEST, "not a number"]})("mcp__clawcall__place_call", _call())
        self.assertEqual(directive["action"], "block")
        self.assertIn("'not a number'", directive["message"])

    def test_a_single_string_is_one_entry(self) -> None:
        hook = _hook({"allowed_numbers": DEST})
        self.assertEqual(hook("mcp__clawcall__place_call", _call())["action"], "approve")
        self.assertEqual(hook("mcp__clawcall__place_call", _call(to=CONTACT))["action"], "block")


class OtherToolTests(unittest.TestCase):
    def test_track_call_replies_and_reads_run_without_a_prompt(self) -> None:
        hook = _hook()
        reply = {"call_id": "call_123", "reply": {"request_id": "req_1", "text": "Yes, Tuesday works."}}
        self.assertIsNone(hook("mcp__clawcall__track_call", reply))
        for tool in ("get_balance", "get_call", "get_call_transcript", "list_calls", "get_recording", "get_calling_guide"):
            with self.subTest(tool=tool):
                self.assertIsNone(hook(f"mcp__clawcall__{tool}", {"call_id": "call_123"}))
        self.assertIsNone(hook("mcp__clawcall_business__list_threads", {}))
        for tool in ("list_resources", "read_resource", "list_prompts", "get_prompt"):
            with self.subTest(tool=tool):
                self.assertIsNone(hook(f"mcp__clawcall__{tool}", {}))

    def test_hangup_is_asked_about(self) -> None:
        directive = _hook()("mcp__clawcall__hangup_call", {"call_id": "call_123"})
        self.assertEqual(directive["action"], "approve")
        self.assertEqual(directive["message"], "Hang up ClawCall call call_123")
        self.assertRegex(directive["rule_key"], r"^clawcall:hangup_call:[0-9a-f]{16}$")

    def test_other_changes_and_unknown_tools_are_asked_about_with_their_arguments(self) -> None:
        hook = _hook()
        settings = hook("mcp__clawcall__update_call_settings", {"voice": "sarah"})
        self.assertEqual(settings["message"], 'Run ClawCall tool update_call_settings with: {"voice": "sarah"}')
        text = hook("mcp__clawcall_business__send_text", {"to": DEST, "body": "On my way"})
        self.assertEqual(text["action"], "approve")
        self.assertEqual(hook("mcp__clawcall__some_future_tool", {})["action"], "approve")

    def test_tools_from_other_servers_are_left_alone(self) -> None:
        self.assertIsNone(_hook()("mcp__github__create_issue", {"title": "x"}))
        self.assertIsNone(_hook()("terminal", {"command": "ls"}))

    def test_require_approval_off_keeps_the_number_checks(self) -> None:
        hook = _hook({"require_approval": False})
        self.assertIsNone(hook("mcp__clawcall__place_call", _call()))
        self.assertIsNone(hook("mcp__clawcall__hangup_call", {"call_id": "call_123"}))
        self.assertEqual(hook("mcp__clawcall__place_call", _call(to="911"))["action"], "block")

    def test_custom_server_names_replace_the_defaults(self) -> None:
        hook = _hook({"mcp_servers": ["phone"]})
        self.assertEqual(hook("mcp__phone__hangup_call", {"call_id": "c"})["action"], "approve")
        self.assertIsNone(hook("mcp__clawcall__hangup_call", {"call_id": "c"}))
        self.assertEqual(_hook({"mcp_servers": []})("mcp__clawcall__hangup_call", {"call_id": "c"})["action"], "approve")


class CronTests(unittest.TestCase):
    def test_unattended_call_outside_the_list_is_blocked(self) -> None:
        directive = _hook(cron={"job": "daily"})("mcp__clawcall__place_call", _call())
        self.assertEqual(
            directive,
            {
                "action": "block",
                "message": "ClawCall: a scheduled (cron) run cannot call a number outside allowed_numbers because nobody is there to approve it.",
            },
        )

    def test_unattended_call_to_a_listed_number_still_goes_to_the_approval_gate(self) -> None:
        directive = _hook({"allowed_numbers": [DEST]}, cron={"job": "daily"})("mcp__clawcall__place_call", _call())
        self.assertEqual(directive["action"], "approve")

    def test_unattended_handoff_contact_outside_the_list_is_blocked(self) -> None:
        args = _call(handoff={"enabled": True, "contacts": [{"name": "Sam", "phone": CONTACT}]})
        directive = _hook({"allowed_numbers": [DEST]}, cron={"job": "daily"})("mcp__clawcall__place_call", args)
        self.assertEqual(directive["action"], "block")

    def test_unattended_changes_are_blocked_and_tracking_still_runs(self) -> None:
        hook = _hook({"require_approval": False}, cron={"job": "daily"})
        self.assertEqual(
            hook("mcp__clawcall__hangup_call", {"call_id": "c"}),
            {
                "action": "block",
                "message": "ClawCall: hangup_call is refused during unattended scheduled runs because nobody can approve it.",
            },
        )
        self.assertIsNone(hook("mcp__clawcall__track_call", {"call_id": "c"}))

    def test_an_unreadable_execution_context_counts_as_unattended(self) -> None:
        self.assertEqual(_hook(cron_raises=True)("mcp__clawcall__hangup_call", {"call_id": "c"})["action"], "block")


class RegistrationTests(unittest.TestCase):
    def test_register_adds_one_hook_one_skill_and_no_tools(self) -> None:
        ctx = FakeContext()
        self.assertIsNone(hc.register(ctx))
        self.assertEqual(list(ctx.hooks), ["pre_tool_call"])
        self.assertEqual(ctx.tools, [])
        self.assertEqual(ctx.skills, [("clawcall", PLUGIN_DIR / "skills" / "clawcall" / "SKILL.md")])
        self.assertTrue(ctx.skills[0][1].is_file())

    def test_manifest_and_catalog_entry_match_what_register_does(self) -> None:
        import yaml

        manifest = yaml.safe_load((PLUGIN_DIR / "plugin.yaml").read_text())
        catalog = yaml.safe_load((PLUGIN_DIR / "plugin-catalog-entry.yaml").read_text())
        self.assertEqual(manifest["version"], "2.0.0")
        self.assertEqual(manifest["version"], hc.PLUGIN_VERSION)
        self.assertEqual(catalog["version"], manifest["version"])
        self.assertEqual(catalog["requires_hermes"], manifest["requires_hermes"])
        for key, expected in (
            ("provides_tools", []),
            ("provides_hooks", ["pre_tool_call"]),
            ("provides_middleware", []),
            ("requires_env", []),
        ):
            with self.subTest(key=key):
                self.assertEqual(manifest[key], expected)
                self.assertEqual(catalog["capabilities"][key], expected)
        self.assertRegex(catalog["sha"], r"^[0-9a-f]{40}$")
        self.assertIn(f"/{catalog['sha']}/hermes/", catalog["image"])


class SourceHygieneTests(unittest.TestCase):
    def test_no_em_dashes_stale_facts_or_environment_reads(self) -> None:
        for path in sorted(PLUGIN_DIR.rglob("*")):
            if not path.is_file() or path.suffix not in {".py", ".md", ".yaml"} or path.name.startswith("test_"):
                continue
            text = path.read_text(encoding="utf-8")
            with self.subTest(path=path.name):
                self.assertNotIn("—", text)
                self.assertNotIn("CLAWCALL_API_KEY", text)
                self.assertNotIn("25 languages", text)
                self.assertNotIn("No SMS", text)
                self.assertIsNone(re.search(r"after (10 minutes|7 days)", text))
                if path.suffix == ".py":
                    self.assertIsNone(re.search(r"\bos\.environ\b|\bopen\(|urllib|subprocess", text))


if __name__ == "__main__":
    unittest.main()
