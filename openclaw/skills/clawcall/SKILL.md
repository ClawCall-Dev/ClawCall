---
name: clawcall
description: Use when the user wants OpenClaw to place a real US or Canadian phone call, navigate phone menus, wait on hold, speak in one of 42 languages, leave voicemail, loop the user into a live call, manage ClawCall voice or inbound reserved-number settings, or check recent calls and transcripts. Not for SMS, email, or non-US numbers.
version: 1.0.0
homepage: https://clawcall.dev
license: MIT
---

# ClawCall

ClawCall gives OpenClaw a real US phone line through the connected `clawcall` OAuth MCP server (`https://api.clawcall.dev/mcp`). No Twilio, Bland, or Vapi account or API key is needed.

## Before dialing

1. Confirm the destination US or Canadian +1 number, who you are calling, the goal, and what decisions the voice agent may make.
2. Call `get_calling_guide` when you need the current structured call fields or examples before calling `place_call`.
3. Never dial numbers outside the US and Canada, emergency numbers (`911`, `988`), or N11 service codes.
4. For passwords, one-time codes, or full payment-card numbers, use live loop-in (`handoff`) so the user speaks the value directly instead of storing it in the call brief.

## During and after a call

- Use `place_call` to start a call, then `track_call` to follow live status updates and answer any mid-call delegation question from the phone agent.
- Use `get_call` and `get_call_transcript` to verify what happened from captured transcript evidence. Do not rely on `outcome` alone to conclude the task succeeded.
- Use `get_balance` to check the user's plan and remaining free trial calls without placing a call.
- Use `get_call_settings` and `update_call_settings` for voice, greeting, and Reserve Plus inbound answering settings.

## Service limits and pricing

- US and Canadian +1 phone numbers only. No SMS.
- 42 spoken languages. One outbound call at a time per account.
- Free trial of 30 calls or 30 minutes, whichever comes first, no card required. Paid flat monthly plans start at $8.99/mo Unlimited, $14.99/mo Unlimited Reserve, and $18.99/mo Unlimited Reserve Plus. Fair use applies; no bulk or automated outreach.
- Recordings delete 10 minutes after a call ends and transcripts delete 7 days after a call ends. ClawCall identifies itself as an AI when asked on a call.
