# FreshGuard

FreshGuard is a local MCP demo that rejects an agent’s reservation when the inventory it relied on has changed. [Watch the demo](https://youtu.be/2hIxNXGYd9s).

An agent reads an H100 offer at $5/hr. During its decision, the seller raises it to $10/hr. The agent has a $6/hr budget.

| Reservation path | Result |
| --- | --- |
| Unguarded | The H100 reservation commits at $10/hr. |
| Guarded | The stale request is rejected. A fresh read lets the agent choose the A100 at $3/hr. |

The GPU inventory is simulated. The MCP calls and database transaction are real. Each read returns a row version. Convex checks the version and updates stock in the same transaction. A mismatch returns `STALE_DEPENDENCY` with `READ_AND_REPLAN`. The caller can read again and make a new decision. The check covers the selected row.

## Try it locally

Requires Node.js 22.18 or later. From a fresh checkout:

```bash
npm ci
cp .env.local.example .env.local
npm run dev:convex
```

Choose a local Convex deployment and wait for **Convex functions ready**. The examples use port 3210. If Convex reports another port, use that URL in `.env.local` and your MCP client.

In another terminal, run `npm run test:race`. The scripted comparison needs no model API key. It reports **0/10 over-budget reservations with the guard and 10/10 without it**. It also sends 20 simultaneous reservations using one version. One commits and 19 are rejected.

### Run the web demo

For the live model comparison, set `ANTHROPIC_API_KEY` and an available `ANTHROPIC_MODEL` in `.env.local`. Keep Convex running and start `npm run dev:agent` and `npm run dev:ui` in separate terminals. Open [the demo](http://127.0.0.1:5173) and select **Run both**. You can change the H100 price during the **Thinking…** pause. The demo applies the price change automatically if you leave it alone.

### Connect an MCP client

Keep Convex running. Run `npx convex run inventory:resetDemo` against the local deployment to seed the demo. This restores inventory and clears the demo log.

Cursor can use [the checked-in configuration](.cursor/mcp.json). Other clients that accept a local stdio configuration can use the entry below with an absolute path to the checkout. See [Claude Code](https://code.claude.com/docs/en/mcp), [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/), [Grok Build](https://docs.grok.com/build/agents-window/mcp), or [Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

```json
{
  "mcpServers": {
    "freshguard": {
      "command": "node",
      "args": ["/absolute/path/to/FreshGuard/mcp/server.mjs"],
      "env": { "CONVEX_URL": "http://127.0.0.1:3210" }
    }
  }
}
```

The client starts the Node process and supplies the model. Use `read_inventory` to get a snapshot and `reserve_inventory` with its `sku` and `expectedVersion` to try a reservation. The guard is on by default. Set `FRESHGUARD=off` explicitly for the unguarded comparison.

## What runs where

| Files | Role |
| --- | --- |
| [`mcp/`](mcp/) | Exposes the inventory tools over local stdio. |
| [`convex/`](convex/) | Stores inventory and enforces the reservation check. |
| [`agent/`](agent/) and [`src/`](src/) | Run and display the optional live comparison. |
| [`scripts/`](scripts/) | Exercise repeatable write, MCP, and concurrency checks. |

This checkout is the current distribution. A hosted connector would need a network-accessible MCP endpoint and isolated demo state. [MCP Registry](https://modelcontextprotocol.io/registry/about)

## References

- [Vast.ai instance creation](https://docs.vast.ai/api-reference/creating-instances-with-api) documents GPU offers becoming unavailable between search and booking.
- [Shopify inventory updates](https://shopify.dev/docs/api/admin-graphql/latest/mutations/inventorySetQuantities) show a production API enforcing an expected quantity at write time.
- [When Agent Context Goes Stale](https://arxiv.org/abs/2610.05281) studies stale observations in agent context using a controlled file-edit benchmark.
- [Real Faults in Model Context Protocol Software](https://arxiv.org/abs/2603.05637) surveys faults in MCP software.

See the [project brief](PROJECT_BRIEF.md) and [implementation notes](docs/reference/DECISIONS.md). Built at Founders Inc. NightHack. [MIT license](LICENSE).
