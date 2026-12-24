import { test } from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import networkHooks from "../src/hooks/network.js";
import { resolveQoreConfig } from "../src/config.js";
import { QoreGasCapError } from "../src/gas-guard.js";

// A throwaway, well-known public test key (Hardhat default account 0); never funded on QoreChain.
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

// `next` is single-use in Hardhat (it advances a shared index): the hook must call it exactly
// once per request; side requests go through connection.provider.request.
function setup({ chainId = 9800, networkName = "custom", networkConfig = {}, estimate = "0x5208", q = {} } = {}) {
  const sent = [];
  const context = { config: { qorechain: resolveQoreConfig(q, {}) } };
  const s = { sent, context, estimate };
  const connection = {
    networkName,
    networkConfig: { chainId, ...networkConfig },
    provider: {
      request: async ({ method, params }) => {
        sent.push({ method, params, side: true });
        if (method === "eth_estimateGas") {
          if (s.estimate instanceof Error) throw s.estimate;
          return s.estimate;
        }
        if (method === "eth_chainId") return "0x2648";
        throw new Error(`unexpected side request ${method}`);
      },
    },
  };
  let nextCalls = 0;
  const next = async (_c, _conn, req) => {
    nextCalls += 1;
    if (nextCalls > 1) throw new Error("next called twice");
    sent.push(req);
    return { jsonrpc: "2.0", id: req.id, result: "0xhash" };
  };
  return Object.assign(s, { connection, next });
}

test("refuses an explicit gas limit above the cap; nothing reaches the node", async () => {
  const h = await networkHooks();
  const s = setup();
  await assert.rejects(
    h.onRequest(s.context, s.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ gas: "0x1000001", data: "0x" }] }, s.next),
    QoreGasCapError,
  );
  assert.equal(s.sent.length, 0);
});

test("passes a gas limit at the cap unchanged", async () => {
  const h = await networkHooks();
  const s = setup();
  const req = { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ gas: "0x1000000" }] };
  await h.onRequest(s.context, s.connection, req, s.next);
  assert.deepEqual(s.sent, [req]);
});

test("fills a missing gas limit from the estimate x gasMultiplier, and guards it", async () => {
  const h = await networkHooks();
  const ok = setup({ estimate: "0x5208", networkConfig: { gasMultiplier: 1.5 } });
  await h.onRequest(ok.context, ok.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ to: "0x0000000000000000000000000000000000000001" }] }, ok.next);
  assert.equal(ok.sent[0].method, "eth_estimateGas");
  assert.equal(ok.sent[1].params[0].gas, "0x7b0c"); // 21000 * 1.5 = 31500
  const over = setup({ estimate: "0xc00000", networkConfig: { gasMultiplier: 1.5 } }); // 12.58M * 1.5 > cap
  await assert.rejects(h.onRequest(over.context, over.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{}] }, over.next), QoreGasCapError);
  assert.equal(over.sent.filter((r) => r.method === "eth_sendTransaction").length, 0);
  const fixed = setup({ networkConfig: { gas: 20_000_000 } });
  await assert.rejects(h.onRequest(fixed.context, fixed.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{}] }, fixed.next), QoreGasCapError);
});

test("refuses an oversize signed raw transaction", async () => {
  const h = await networkHooks();
  const s = setup();
  const raw = await privateKeyToAccount(KEY).signTransaction({ chainId: 9800, nonce: 0, type: "eip1559", gas: 17_000_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, to: "0x0000000000000000000000000000000000000001" });
  await assert.rejects(h.onRequest(s.context, s.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: [raw] }, s.next), QoreGasCapError);
});

test("leaves other chains, other methods and a disabled guard alone", async () => {
  const h = await networkHooks();
  const eth = setup({ chainId: 1 });
  await h.onRequest(eth.context, eth.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ gas: "0x2000000" }] }, eth.next);
  assert.equal(eth.sent.length, 1);
  const preset = setup({ chainId: 31337, networkName: "qoreLocal" }); // guarded by name
  await assert.rejects(h.onRequest(preset.context, preset.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ gas: "0x2000000" }] }, preset.next), QoreGasCapError);
  const off = setup({ q: { gasCap: false } });
  await h.onRequest(off.context, off.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ gas: "0x2000000" }] }, off.next);
  assert.equal(off.sent.length, 1);
  const call = setup();
  await h.onRequest(call.context, call.connection, { jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ gas: "0x2000000" }] }, call.next);
  assert.equal(call.sent.length, 1);
  const custom = setup({ q: { gasCap: 1_000_000 } });
  await assert.rejects(h.onRequest(custom.context, custom.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ gas: "0x100000" }] }, custom.next), /cap of 1,000,000/);
});

test("asks eth_chainId once when the network config has none", async () => {
  const h = await networkHooks();
  const s = setup();
  delete s.connection.networkConfig.chainId;
  await assert.rejects(h.onRequest(s.context, s.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ gas: "0x2000000" }] }, s.next), QoreGasCapError);
  await assert.rejects(h.onRequest(s.context, s.connection, { jsonrpc: "2.0", id: 2, method: "eth_sendTransaction", params: [{ gas: "0x2000000" }] }, s.next), QoreGasCapError);
  assert.equal(s.sent.filter((r) => r.method === "eth_chainId").length, 1);
});

test("an estimate that fails for lack of gas is refused as over the cap; a revert goes through", async () => {
  const h = await networkHooks();
  const s = setup({ estimate: new Error("gas required exceeds allowance (16777216)") });
  await assert.rejects(
    h.onRequest(s.context, s.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{}] }, s.next),
    /needs more gas than the per-transaction cap of 16,777,216 \(gas estimation failed: gas required exceeds allowance/,
  );
  assert.equal(s.sent.filter((r) => r.method === "eth_sendTransaction").length, 0);
  const r = setup({ estimate: new Error("execution reverted: nope") });
  await h.onRequest(r.context, r.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{}] }, r.next);
  assert.equal(r.sent.at(-1).method, "eth_sendTransaction");
});

test("a node whose estimate ceiling is below the cap gets its own message", async () => {
  const h = await networkHooks();
  const s = setup({ estimate: new Error("rpc error: code = Unknown desc = gas required exceeds allowance (5000000)") });
  await assert.rejects(
    h.onRequest(s.context, s.connection, { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ maxFeePerGas: "0x1" }] }, s.next),
    (e) => e.code === "QORE_ESTIMATE_LIMIT" && /estimates at most 5,000,000 gas, below the per-transaction cap of 16,777,216/.test(e.message),
  );
  // fee fields are not sent to the estimate
  assert.equal(s.sent[0].params[0].maxFeePerGas, undefined);
});
