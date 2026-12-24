import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, pad, toHex, zeroHash } from "viem";
import { explain, REGISTRY, report } from "../src/index.ts";
import { node } from "./node.ts";

const A = "0x1111111111111111111111111111111111111111", HEAD = 10_000_000;
// One block takes 0.1 seconds here. The address held 1 USDG before block 9,000,000 and 5 USDG after it.
const block = (n: number) => ({ number: toHex(n), timestamp: toHex(1_790_000_000 - Math.round((HEAD - n) / 10)), hash: zeroHash, parentHash: zeroHash, transactions: [], gasLimit: "0x1", gasUsed: "0x1", size: "0x1", difficulty: "0x0", nonce: "0x0" });
const answers = (code: string, registered: `0x${string}` = "0x") => ({ eth_chainId: "0x1237", eth_getBlockByNumber: ([n]: any[]) => block(n === "latest" ? HEAD : Number(n)), eth_getBalance: "0xde0b6b3a7640000", eth_call: ([q, n]: any[]) => q.to.toLowerCase() === REGISTRY.toLowerCase() ? encodeAbiParameters([{ type: "bytes" }], [registered]) : pad(toHex(Number(n) < 9_000_000 ? 1_000_000 : 5_000_000), { size: 32 }), eth_getTransactionCount: "0x3", eth_getCode: code });

test("reads the balances now and in the past", async () => {
  const n = await node(answers("0x"));
  try {
    const r = await report(A, n.url);
    assert.equal(r.eth, "1"); assert.equal(r.usdg, "5"); assert.equal(r.sent, 3); assert.equal(r.contract, false);
    // 30 days is 25.9 million blocks, before the first block, so there is no such point.
    assert.deepEqual(r.past.map((p) => [p.days, p.block, p.usdg]), [[1, 9_136_000, "5"], [7, 3_952_000, "1"]]);
    assert.equal(Date.parse(r.at) - Date.parse(r.past[0].at), 86_400_000);
    assert.deepEqual(r.leaks.map((l) => l.split(":")[0]), ["Balance", "Activity", "History"]);
  } finally { n.close(); }
});
test("names a contract, and says nothing about history that did not change", () => {
  const p = { days: 1, block: 1, at: "", eth: "0", usdg: "0" };
  assert.deepEqual(explain({ address: A, block: 2, at: "", eth: "0", usdg: "0", sent: 0, contract: true, registered: false, past: [p] }).map((l) => l.split(":")[0]), ["Balance", "Code", "Activity"]);
});
test("refuses a bad address and a different chain", async () => {
  await assert.rejects(report("0x12"), /full address/);
  const n = await node({ eth_chainId: "0x1" });
  try { await assert.rejects(report(A, n.url), /chain 1/); } finally { n.close(); }
});
test("shows a registered Whispay address", async () => {
  const n = await node(answers("0x", "0x1234"));
  try { const r = await report(A, n.url); assert.equal(r.registered, true); assert.ok(r.leaks.some((l) => l.startsWith("Whispay:"))); } finally { n.close(); }
});
