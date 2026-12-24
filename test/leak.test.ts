import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics, pad, parseAbi, toHex, zeroHash } from "viem";
import { contacts, explain, links, REGISTRY, report, toMarkdown, USDG } from "../src/index.ts";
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
const B = `0x${"2".repeat(40)}` as const, C = `0x${"3".repeat(40)}` as const, transfer = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
/** A node that filters logs as a real node does. */
const ledger = (moves: [string, string, number, number][]) => ({ eth_chainId: "0x1237", eth_blockNumber: toHex(1000), eth_getLogs: ([q]: any[]) => moves
  .map(([from, to, usdg, at]) => ({ at, topics: encodeEventTopics({ abi: transfer, eventName: "Transfer", args: { from: from as any, to: to as any } }), usdg }))
  .filter((m) => m.at >= Number(q.fromBlock) && m.at <= Number(q.toBlock) && q.topics.every((t: string | null, i: number) => !t || t === m.topics[i]))
  .map((m) => ({ address: USDG, topics: m.topics, data: pad(toHex(m.usdg * 1e6), { size: 32 }), blockNumber: toHex(m.at), blockHash: zeroHash, transactionHash: zeroHash, transactionIndex: "0x0", logIndex: "0x0", removed: false })) });
test("lists who moved USDG with the address, inside the range only", async () => {
  const n = await node(ledger([[A, B, 5, 990], [B, A, 2, 850], [C, A, 1, 801], [C, A, 9, 800], [A, A, 7, 900], [B, C, 4, 900]]));
  try {
    const r = await contacts(A, 200, { rpc: n.url });
    assert.deepEqual([r.fromBlock, r.toBlock], [801, 1000]);
    assert.deepEqual(r.list, [{ address: B, in: "2", out: "5", transfers: 2 }, { address: C, in: "1", out: "0", transfers: 1 }]);
    for (const bad of [0, 1.5, NaN, 50_001]) await assert.rejects(contacts(A, bad, { rpc: n.url }), /500 requests/);
  } finally { n.close(); }
});
test("finds what connects two addresses", async () => {
  const D = `0x${"4".repeat(40)}`, n = await node(ledger([[A, B, 5, 990], [C, A, 1, 950], [B, C, 4, 900], [D, A, 1, 900]]));
  try {
    const r = links([await contacts(A, 200, { rpc: n.url }), await contacts(B, 200, { rpc: n.url })]);
    assert.deepEqual(r, { direct: [[A, B]], shared: [{ address: C, with: [A, B] }] });
  } finally { n.close(); }
});
test("reads the days that you select", async () => {
  const n = await node(answers("0x"));
  try {
    assert.deepEqual((await report(A, n.url, [2, 3])).past.map((p) => p.days), [2, 3]); assert.deepEqual((await report(A, n.url, [])).past, []);
    for (const bad of [[0], [1.5], [NaN], Array(31).fill(1)]) await assert.rejects(report(A, n.url, bad), /whole number/);
  } finally { n.close(); }
});
test("the Markdown holds one row for each time and each contact", async () => {
  const n = await node({ ...answers("0x"), ...ledger([[A, B, 5, 990]]) });
  try { const md = toMarkdown({ ...(await report(A, n.url)), contacts: await contacts(A, 100, { rpc: n.url }) }); assert.equal(md.match(/^\| (Now|\d+ days? ago) /gm)!.length, 3); assert.ok(md.includes(`| ${B} | 0 | 5 | 1 |`)); } finally { n.close(); }
});
