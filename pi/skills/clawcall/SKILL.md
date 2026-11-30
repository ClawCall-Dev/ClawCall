---
name: clawcall
description: Use when the user wants Pi to place a real US +1 phone call, navigate phone menus, wait on hold, speak in one of 25 languages, leave voicemail, loop the user into a live call, manage ClawCall voice or Reserve Plus inbound settings, or inspect call transcripts. Not for SMS, email, or non-US numbers.
version: 1.0.0
homepage: https://clawcall.dev
license: MIT
---

# ClawCall for Pi

ClawCall connects Pi to a real US +1 phone line over ClawCall's hosted OAuth 2.1 MCP server (`https://api.clawcall.dev/mcp`). No Twilio, Bland, or Vapi account or API key is required.

## First-time sign-in

If the `clawcall` MCP server is not signed in yet, instruct the user to run `/mcp login clawcall` (or `pi mcp login clawcall`) and approve `calls:read` and `calls:write`.

## Before dialing

1. Confirm the US +1 destination number, recipient, goal, and decision limits with the user.
2. Call `mcp__clawcall__get_calling_guide` when you need the current structured call fields and examples.
3. Never dial non-US numbers, emergency numbers (`911`, `988`), N11 service codes, or premium-rate (`900`, `976`) numbers.
4. For passwords, live one-time codes, or payment-card numbers, use live loop-in (`handoff`) so the user speaks them directly instead of writing them into the call brief.

## During and after a call

- Start a call with `mcp__clawcall__place_call`, then follow live updates and mid-call delegation questions with `mcp__clawcall__track_call`.
- Read `mcp__clawcall__get_call` and `mcp__clawcall__get_call_transcript` to verify what happened from captured transcript evidence.
- Check plan and remaining trial allowance safely with `mcp__clawcall__get_balance` without placing a call.

## Service limits and pricing

- US +1 numbers only (no Canada or international numbers). No SMS. 25 spoken languages. One outbound call at a time per account.
- Free trial of 30 calls or 30 minutes, whichever comes first, no credit card required. Paid plans start at $8.99/mo Unlimited, $14.99/mo Unlimited Reserve, and $18.99/mo Unlimited Reserve Plus. Fair use applies.
- Recordings delete after 10 minutes and transcripts after 7 days. ClawCall states it is an AI when asked on a call.
