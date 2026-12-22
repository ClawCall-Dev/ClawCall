---
name: clawcall
description: Use when the user wants OpenClaw to place a real US or Canadian phone call, navigate phone menus, wait on hold, speak in one of 42 languages, leave voicemail, loop the user into a live call, manage ClawCall voice or inbound reserved-number settings, or check recent calls and transcripts. Not for SMS, email, or non-US numbers.
version: 1.0.1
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
- Use `get_call_settings` and `update_call_settings` for voice, greeting, and inbound answering settings. Inbound answering needs the Personal plan, or Unlimited Reserve Plus on an older account.

## Service limits and pricing

- US and Canadian +1 phone numbers only. No SMS.
- 42 spoken languages. One outbound call at a time per account.
- Free trial: 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Then the Personal plan is $18.99/mo: unlimited calls, your own number, and an assistant that answers it. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up. Accounts opened on an earlier plan keep it and its price. `get_balance` says which plan this account has and what is left; go by that, not by this line. Fair use applies; no bulk or automated outreach.
- Recordings delete 10 minutes after a call ends and transcripts delete 7 days after a call ends. ClawCall identifies itself as an AI when asked on a call.
