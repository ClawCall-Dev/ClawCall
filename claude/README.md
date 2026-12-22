# ClawCall plugin for Claude

Connects Claude and Claude Code to [ClawCall](https://clawcall.dev), a hosted voice-calling service that lets your agent place real US and Canadian phone calls over OAuth 2.1 MCP (`https://api.clawcall.dev/mcp`) without a Twilio, Bland, or Vapi account.

## Quick install (Claude Code)

```bash
claude mcp add --transport http clawcall https://api.clawcall.dev/mcp
```

Or submit/manage this plugin directory (`claude/`) through [claude.ai/directory/manage](https://claude.ai/directory/manage).

## Pricing and limits

- Free trial: 14 days, 30 calls or 60 minutes, whichever comes first, counting calls you make and calls you get. Sign-up asks for a card, and some people can skip that step. With a card on file, the plan starts and charges $18.99 when the trial ends, which is sooner if it's used up.
- Personal plan: $18.99/mo for unlimited calls, your own number, and an assistant that answers it. Accounts opened on an earlier plan keep it and its price.
- US and Canadian +1 numbers only, 42 spoken languages, one outbound call at a time per account, fair use applies, no SMS.
- Setup guide: https://clawcall.dev/guides/claude-mcp
