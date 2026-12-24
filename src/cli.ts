#!/usr/bin/env node
import { parseArgs } from "node:util";
import { report, RPC } from "./index.ts";

const HELP = `See what an address on Robinhood Chain shows to everyone.

  whispay-aria <0x address>

  --rpc <url>   use your own archive node (default: ${RPC})
  --json        print JSON

The node that you use can see which address you check.`;
try {
  const { values: o, positionals: [address] } = parseArgs({ allowPositionals: true, options: { rpc: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (o.help || !address) { console.log(HELP); process.exit(o.help ? 0 : 1); }
  const r = await report(address, o.rpc);
  console.log(o.json ? JSON.stringify(r, null, 2) : `${r.address}\nBlock ${r.block}, ${r.at}\n\n${r.leaks.map((l) => `- ${l}`).join("\n")}`);
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
