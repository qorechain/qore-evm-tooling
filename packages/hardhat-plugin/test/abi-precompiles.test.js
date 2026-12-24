import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { toFunctionSelector, encodeFunctionResult, encodeFunctionData, decodeFunctionData, toHex } from "viem";
import { IQORE_CROSSVM_ABI, IQORE_PQC_ABI, IQORE_CONSENSUS_ABI } from "../src/abi.js";
import { CROSSVM_SELECTORS, QORE_PRECOMPILES } from "../src/constants.js";
import {
  crossVmCallData,
  crossVmCallWithCallbackData,
  crossVmCallRequest,
  pqcKeyStatus,
  rlConsensusParams,
  qoreStatus,
  assertPrecompileActive,
  PrecompileInactiveError,
  clearRestCache,
} from "../src/precompiles.js";

// The chain's canonical ABI, when QORE_CORE_DIR points at a qorechain-core checkout.
const CORE = process.env.QORE_CORE_DIR;
const CHAIN_ABI = CORE ? path.join(CORE, "contracts/abi/IQoreCrossVM.json") : "";

test("bridge selectors match the chain", () => {
  assert.equal(toFunctionSelector(IQORE_CROSSVM_ABI[0]), CROSSVM_SELECTORS.executeCrossVMCall);
  assert.equal(toFunctionSelector(IQORE_CROSSVM_ABI[1]), CROSSVM_SELECTORS.executeCrossVMCallWithCallback);
  assert.equal(CROSSVM_SELECTORS.executeCrossVMCall, "0x3c11078c");
  assert.equal(CROSSVM_SELECTORS.executeCrossVMCallWithCallback, "0xe152b7a0");
});

test("bridge ABI equals the chain's canonical ABI file", { skip: !(CHAIN_ABI && fs.existsSync(CHAIN_ABI)) && "set QORE_CORE_DIR to a qorechain-core checkout" }, () => {
  const chain = JSON.parse(fs.readFileSync(CHAIN_ABI, "utf8"));
  const sel = (abi) => abi.filter((x) => x.type === "function").map((f) => toFunctionSelector(f)).sort();
  assert.deepEqual(sel(IQORE_CROSSVM_ABI), sel(chain));
});

test("pqc and consensus selectors", () => {
  assert.equal(toFunctionSelector("function pqcKeyStatus(address)"), toFunctionSelector(IQORE_PQC_ABI[1]));
  assert.equal(toFunctionSelector("function pqcVerify(bytes,bytes,bytes)"), toFunctionSelector(IQORE_PQC_ABI[0]));
  assert.equal(toFunctionSelector("function rlConsensusParams()"), toFunctionSelector(IQORE_CONSENSUS_ABI[0]));
});

test("crossVmCallData encodes a CosmWasm execute message", () => {
  const data = crossVmCallData({ targetContract: "qor1contract", payload: { increment: {} } });
  assert.ok(data.startsWith("0x3c11078c"));
  const { args } = decodeFunctionData({ abi: IQORE_CROSSVM_ABI, data });
  assert.equal(args[0], 1);
  assert.equal(args[1], "qor1contract");
  assert.equal(Buffer.from(args[2].slice(2), "hex").toString(), '{"increment":{}}');
  const cb = crossVmCallWithCallbackData({ targetVM: 2, targetContract: "Prog111", payload: "0x01" });
  assert.ok(cb.startsWith("0xe152b7a0"));
  const req = crossVmCallRequest({ targetContract: "qor1x", payload: "{}" });
  assert.equal(req.to.toLowerCase(), QORE_PRECOMPILES.crossVmBridge);
  assert.equal(req.value, 0n);
});

test("bridge encoders refuse what the chain refuses", () => {
  assert.throws(() => crossVmCallData({ targetVM: 0x81, targetContract: "qor1x", payload: "{}" }), /bit 0x80/);
  assert.throws(() => crossVmCallData({ targetVM: 0, targetContract: "qor1x", payload: "{}" }), /targetVM 1/);
  assert.throws(() => crossVmCallWithCallbackData({ targetVM: 0, targetContract: "qor1x", payload: "{}" }), /targetVM 1/);
  assert.throws(() => crossVmCallData({ targetContract: "", payload: "{}" }), /targetContract/);
});

function fakeProvider(answer) {
  const calls = [];
  return {
    calls,
    request: async ({ method, params }) => {
      calls.push({ method, params });
      return typeof answer === "function" ? answer(params[0]) : answer;
    },
  };
}

test("readers refuse empty data from an inactive precompile", async () => {
  const p = fakeProvider("0x");
  await assert.rejects(pqcKeyStatus(p, "0x0000000000000000000000000000000000000001"), PrecompileInactiveError);
  await assert.rejects(rlConsensusParams(p), (e) => e.code === "QORE_PRECOMPILE_INACTIVE");
});

test("readers decode the precompile's answer", async () => {
  const ret = encodeFunctionResult({ abi: IQORE_PQC_ABI, functionName: "pqcKeyStatus", result: [true, 1, toHex(new Uint8Array(4)), true] });
  const p = fakeProvider(ret);
  const s = await pqcKeyStatus(p, "0x6b35F7845F3c7410f90B8b3f3C5e20420551D2fD");
  assert.deepEqual(s, { registered: true, algorithmId: 1, pubkey: "0x00000000", possessionProven: true });
  assert.equal(p.calls[0].params[0].to.toLowerCase(), QORE_PRECOMPILES.pqcKeyStatus);
  assert.equal(p.calls[0].params[0].data, encodeFunctionData({ abi: IQORE_PQC_ABI, functionName: "pqcKeyStatus", args: ["0x6b35F7845F3c7410f90B8b3f3C5e20420551D2fD"] }));
  const rl = encodeFunctionResult({ abi: IQORE_CONSENSUS_ABI, functionName: "rlConsensusParams", result: [5000n, 100n, 100n, 7n] });
  assert.deepEqual(await rlConsensusParams(fakeProvider(rl)), { blockTimeMs: 5000n, baseGasPrice: 100n, validatorSetSize: 100n, epoch: 7n });
});

function fakeFetch(map) {
  return async (url) => {
    const key = Object.keys(map).find((k) => String(url).endsWith(k));
    if (!key) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => map[key] };
  };
}

test("qoreStatus backs off on 429 and caches", async () => {
  clearRestCache();
  let calls = 0;
  const fetch = async (url) => {
    calls++;
    if (calls === 1) return { ok: false, status: 429, json: async () => ({}) };
    if (String(url).endsWith("/cosmos/evm/vm/v1/params")) return { ok: true, status: 200, json: async () => ({ params: { active_static_precompiles: [] } }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const retry = { baseDelayMs: 1, sleep: async () => {} };
  await qoreStatus({ rest: "https://cache.example", fetch, retry });
  const after = calls;
  await qoreStatus({ rest: "https://cache.example", fetch, retry });
  // params come from the cache; the two 404 answers are neither cached nor retried
  assert.equal(calls, after + 2);
  clearRestCache();
});

test("qoreStatus reads active precompiles, cap and callback switch", async () => {
  clearRestCache();
  const fetch = fakeFetch({
    "/cosmos/evm/vm/v1/params": { params: { active_static_precompiles: ["0x0000000000000000000000000000000000000901", "0x0000000000000000000000000000000000000a02"] } },
    "/qorechain/pqc/v1/evm_limits": { tx_max_gas: "16777216", precompile_input_max_bytes: "16384" },
    "/qorechain/pqc/v1/protocol_features": { features: [{ name: "crossvm-evm-callback", enabled: true }, { name: "evm-tx-gas-cap-eip7825", enabled: true }] },
  });
  const s = await qoreStatus({ rest: "https://rest.example", fetch });
  assert.equal(s.precompiles.crossVmBridge, true);
  assert.equal(s.precompiles.pqcKeyStatus, true);
  assert.equal(s.precompiles.pqcVerify, false);
  assert.equal(s.precompiles.aiRiskScore, false);
  assert.equal(s.txGasCap, 16777216);
  assert.equal(s.crossVmCallback, true);
  await assert.rejects(assertPrecompileActive("pqcVerify", { rest: "https://rest.example", fetch }), PrecompileInactiveError);
  await assert.doesNotReject(assertPrecompileActive("crossVmBridge", { rest: "https://rest.example", fetch }));
  // mainnet today: nothing active
  clearRestCache();
  const none = await qoreStatus({
    rest: "https://rest.example",
    fetch: fakeFetch({ "/cosmos/evm/vm/v1/params": { params: { active_static_precompiles: [] } } }),
  });
  assert.ok(Object.values(none.precompiles).every((v) => v === false));
  assert.equal(none.txGasCap, undefined);
});
