// Read-only helpers for the QoreChain precompiles, over any EIP-1193 provider
// (a Hardhat network connection's `provider`, ethers' BrowserProvider source, viem's transport).
//
// A call to an inactive precompile SUCCEEDS with empty data, so every reader
// here refuses empty return data instead of decoding it as an answer, and
// `qoreStatus` reads which precompiles governance has activated.

import { encodeFunctionData, decodeFunctionResult, toHex, getAddress, isHex } from "viem";
import { IQORE_CROSSVM_ABI, IQORE_PQC_ABI, IQORE_RISK_ABI, IQORE_CONSENSUS_ABI } from "./abi.js";
import {
  QORE_PRECOMPILES,
  STANDARD_PRECOMPILES,
  QORE_REST_BY_CHAIN,
  BRIDGE_TARGET_VM,
  FEATURE_CROSSVM_CALLBACK,
  FEATURE_GAS_CAP_EIP7825,
} from "./constants.js";

export class PrecompileInactiveError extends Error {
  constructor(name, address) {
    super(
      `the ${name} precompile (${address}) returned no data: it is not active on this network. ` +
        "Check `active_static_precompiles` (npx hardhat qore:status).",
    );
    this.name = "PrecompileInactiveError";
    this.code = "QORE_PRECOMPILE_INACTIVE";
    this.precompile = name;
    this.address = address;
  }
}

const bytesHex = (b) => (typeof b === "string" ? (isHex(b) ? b : toHex(new TextEncoder().encode(b))) : toHex(b));

async function ethCall(provider, to, data) {
  return provider.request({ method: "eth_call", params: [{ to, data }, "latest"] });
}

async function readPrecompile(provider, name, abi, functionName, args = []) {
  const to = getAddress(QORE_PRECOMPILES[name]);
  const data = encodeFunctionData({ abi, functionName, args });
  const ret = await ethCall(provider, to, data);
  if (!ret || ret === "0x") throw new PrecompileInactiveError(name, QORE_PRECOMPILES[name]);
  return decodeFunctionResult({ abi, functionName, data: ret });
}

/** `pqcKeyStatus(account)` at 0x0A02. */
export async function pqcKeyStatus(provider, account) {
  const [registered, algorithmId, pubkey, possessionProven] = await readPrecompile(
    provider,
    "pqcKeyStatus",
    IQORE_PQC_ABI,
    "pqcKeyStatus",
    [getAddress(account)],
  );
  return { registered, algorithmId: Number(algorithmId), pubkey, possessionProven };
}

/** `pqcVerify(pubkey, signature, message)` at 0x0A01 (ML-DSA-87, no prehash, empty context). */
export async function pqcVerify(provider, { pubkey, signature, message }) {
  return readPrecompile(provider, "pqcVerify", IQORE_PQC_ABI, "pqcVerify", [bytesHex(pubkey), bytesHex(signature), bytesHex(message)]);
}

/** `rlConsensusParams()` at 0x0C01. */
export async function rlConsensusParams(provider) {
  const [blockTime, baseGasPrice, validatorSetSize, epoch] = await readPrecompile(
    provider,
    "rlConsensusParams",
    IQORE_CONSENSUS_ABI,
    "rlConsensusParams",
  );
  return { blockTimeMs: blockTime, baseGasPrice, validatorSetSize, epoch };
}

/** `aiRiskScore(txData)` at 0x0B01 (a length-only heuristic; not active on the public networks today). */
export async function aiRiskScore(provider, txData) {
  const [score, level] = await readPrecompile(provider, "aiRiskScore", IQORE_RISK_ABI, "aiRiskScore", [bytesHex(txData)]);
  return { score, level: Number(level) };
}

/** `aiAnomalyCheck(sender, amountUqor)` at 0x0B02 (not active on the public networks today). */
export async function aiAnomalyCheck(provider, sender, amountUqor) {
  const [anomalyScore, flagged] = await readPrecompile(provider, "aiAnomalyCheck", IQORE_RISK_ABI, "aiAnomalyCheck", [
    getAddress(sender),
    BigInt(amountUqor),
  ]);
  return { anomalyScore, flagged };
}

function checkTargetVm(targetVM, withCallback) {
  if (!Number.isInteger(targetVM) || targetVM < 0 || targetVM > 255) throw new Error(`targetVM ${targetVM} is not a uint8`);
  if (withCallback) {
    if (targetVM !== BRIDGE_TARGET_VM.cosmwasm && targetVM !== BRIDGE_TARGET_VM.svm) {
      throw new Error(`executeCrossVMCallWithCallback takes targetVM 1 (CosmWasm) or 2 (SVM), got ${targetVM}`);
    }
  } else if (targetVM & 0x80) {
    throw new Error(
      `targetVM 0x${targetVM.toString(16)} sets bit 0x80, which the network refuses from v3.3.0; ` +
        "use executeCrossVMCallWithCallback to be called back",
    );
  } else if (targetVM !== BRIDGE_TARGET_VM.cosmwasm && targetVM !== BRIDGE_TARGET_VM.svm) {
    throw new Error(`the bridge calls targetVM 1 (CosmWasm) or 2 (SVM), got ${targetVM}`);
  }
}

function payloadHex(payload) {
  if (payload === undefined) throw new Error("payload is required");
  if (typeof payload === "object" && !(payload instanceof Uint8Array)) {
    return toHex(new TextEncoder().encode(JSON.stringify(payload))); // a CosmWasm execute message
  }
  return bytesHex(payload);
}

/**
 * Calldata for `executeCrossVMCall(uint8,string,bytes)` (selector 0x3c11078c).
 * `payload` may be a JSON-able object (a CosmWasm execute message), a string, bytes or hex.
 */
export function crossVmCallData({ targetVM = BRIDGE_TARGET_VM.cosmwasm, targetContract, payload }) {
  checkTargetVm(targetVM, false);
  if (typeof targetContract !== "string" || !targetContract) throw new Error("targetContract is required");
  return encodeFunctionData({ abi: IQORE_CROSSVM_ABI, functionName: "executeCrossVMCall", args: [targetVM, targetContract, payloadHex(payload)] });
}

/** Calldata for `executeCrossVMCallWithCallback(uint8,string,bytes)` (selector 0xe152b7a0, chain v3.3.0). */
export function crossVmCallWithCallbackData({ targetVM = BRIDGE_TARGET_VM.cosmwasm, targetContract, payload }) {
  checkTargetVm(targetVM, true);
  if (typeof targetContract !== "string" || !targetContract) throw new Error("targetContract is required");
  return encodeFunctionData({
    abi: IQORE_CROSSVM_ABI,
    functionName: "executeCrossVMCallWithCallback",
    args: [targetVM, targetContract, payloadHex(payload)],
  });
}

/** A transaction request for a bridge call (plain CALL, no value). Send it with the connection's signer. */
export function crossVmCallRequest(args, { withCallback = false } = {}) {
  return {
    to: getAddress(QORE_PRECOMPILES.crossVmBridge),
    data: withCallback ? crossVmCallWithCallbackData(args) : crossVmCallData(args),
    value: 0n,
  };
}

/** Decode the `bytes result` a bridge call returns. */
export function decodeCrossVmResult(returnData) {
  return decodeFunctionResult({ abi: IQORE_CROSSVM_ABI, functionName: "executeCrossVMCall", data: returnData });
}

// Read-only REST GETs: a short cache (public edges rate-limit per IP) and backoff on 429/5xx.
const restCache = new Map();
const CACHE_MS = 15_000;

export function clearRestCache() {
  restCache.clear();
}

async function getJson(fetchImpl, url, { retries = 4, baseDelayMs = 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const hit = restCache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.body;
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const r = await fetchImpl(url, { headers: { "User-Agent": "qorechain-hardhat-plugin" } });
    if (r.ok) {
      const body = await r.json();
      restCache.set(url, { at: Date.now(), body });
      return body;
    }
    last = new Error(`HTTP ${r.status} from ${url}`);
    if (r.status !== 429 && r.status < 500) break;
    if (attempt < retries) await sleep(Math.min(30_000, baseDelayMs * 2 ** attempt));
  }
  throw last;
}

/**
 * Read what a network has switched on: the active precompiles, the gas cap in force,
 * and whether the bridge callback method is enabled. Read-only, over REST.
 */
export async function qoreStatus({ rest, chainId, fetch: fetchImpl = globalThis.fetch, retry } = {}) {
  const base = (rest ?? QORE_REST_BY_CHAIN[Number(chainId)])?.replace(/\/+$/, "");
  if (!base) throw new Error(`no REST endpoint known for chain ${chainId}; pass rest`);
  const [vm, limits, features] = await Promise.all([
    getJson(fetchImpl, `${base}/cosmos/evm/vm/v1/params`, retry),
    getJson(fetchImpl, `${base}/qorechain/pqc/v1/evm_limits`, retry).catch(() => undefined),
    getJson(fetchImpl, `${base}/qorechain/pqc/v1/protocol_features`, retry).catch(() => undefined),
  ]);
  const active = (vm?.params?.active_static_precompiles ?? []).map((a) => a.toLowerCase());
  const known = { ...QORE_PRECOMPILES, ...STANDARD_PRECOMPILES };
  const precompiles = Object.fromEntries(Object.entries(known).map(([name, addr]) => [name, active.includes(addr.toLowerCase())]));
  const enabled = new Set((features?.features ?? []).filter((f) => f.enabled).map((f) => f.name));
  return {
    rest: base,
    activePrecompiles: vm?.params?.active_static_precompiles ?? [],
    precompiles,
    txGasCap: limits?.tx_max_gas !== undefined ? Number(limits.tx_max_gas) : undefined,
    precompileInputMaxBytes: limits?.precompile_input_max_bytes !== undefined ? Number(limits.precompile_input_max_bytes) : undefined,
    crossVmCallback: features ? enabled.has(FEATURE_CROSSVM_CALLBACK) : undefined,
    gasCapEip7825: features ? enabled.has(FEATURE_GAS_CAP_EIP7825) : undefined,
  };
}

/** Throw unless `name` (a key of QORE_PRECOMPILES / STANDARD_PRECOMPILES) is active. */
export async function assertPrecompileActive(name, opts) {
  const s = await qoreStatus(opts);
  if (!(name in s.precompiles)) throw new Error(`unknown precompile ${name}`);
  if (!s.precompiles[name]) {
    const addr = QORE_PRECOMPILES[name] ?? STANDARD_PRECOMPILES[name];
    throw new PrecompileInactiveError(name, addr);
  }
  return s;
}
