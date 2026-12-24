// The gas-cap guard: refuse, before anything is signed or sent, an EVM
// transaction whose gas limit is above the network's per-transaction cap
// (16,777,216 from chain v3.3.0). The node would refuse it anyway; failing
// here gives a clear message and never spends a window slot.

import { parseTransaction } from "viem";
import { QORE_TX_GAS_CAP } from "./constants.js";

export class QoreGasCapError extends Error {
  /**
   * @param {object} p
   * @param {bigint} p.gas      the gas limit asked for
   * @param {bigint} p.cap      the cap in force
   * @param {string} [p.network] network name, for the message
   * @param {number|bigint} [p.chainId]
   * @param {string} [p.method] the JSON-RPC method that carried it
   */
  constructor({ gas, cap, network, chainId, method, estimateError }) {
    const where = [network && `network "${network}"`, chainId !== undefined && `chain ${chainId}`].filter(Boolean).join(", ");
    const what =
      gas !== undefined
        ? `the transaction asks for ${fmt(gas)} gas, above the per-transaction cap of ${fmt(cap)}`
        : `the transaction needs more gas than the per-transaction cap of ${fmt(cap)} (gas estimation failed: ${estimateError})`;
    super(
      `QoreChain gas-cap guard: ${what}${where ? ` on ${where}` : ""}. The network refuses any EVM transaction above the cap. ` +
        "Lower the gas limit, or split the work into several transactions. Nothing was sent.",
    );
    this.name = "QoreGasCapError";
    this.code = "QORE_GAS_CAP_EXCEEDED";
    this.gas = gas;
    this.cap = cap;
    this.method = method;
  }
}

/**
 * The node could not estimate because its own RPC estimate ceiling (the node's JSON-RPC gas cap)
 * is below the chain's per-transaction cap. Observed 2026-12-22: 5,000,000 on the public testnet
 * endpoint and 10,000,000 on mainnet's. A transaction between that ceiling and the chain cap can
 * still be sent with an explicit gas limit.
 */
export class QoreEstimateLimitError extends Error {
  constructor({ allowance, cap, network, chainId, estimateError }) {
    const where = [network && `network "${network}"`, chainId !== undefined && `chain ${chainId}`].filter(Boolean).join(", ");
    super(
      `QoreChain gas-cap guard: the node${where ? ` (${where})` : ""} estimates at most ${fmt(allowance)} gas, below the ` +
        `per-transaction cap of ${fmt(cap)}, and this transaction needs more than that (${estimateError}). ` +
        `Set an explicit gas limit (at most ${fmt(cap)}) after measuring the need, or split the work. Nothing was sent.`,
    );
    this.name = "QoreEstimateLimitError";
    this.code = "QORE_ESTIMATE_LIMIT";
    this.allowance = BigInt(allowance);
    this.cap = cap;
  }
}

/** The allowance a node names in "gas required exceeds allowance (N)", if any. */
export function estimateAllowance(message) {
  const m = /allowance \((\d+)\)/i.exec(String(message ?? ""));
  return m ? BigInt(m[1]) : undefined;
}

/** Whether a failed eth_estimateGas means "needs more than the cap" (not a revert). */
export function isOverCapEstimateError(message) {
  return /exceeds allowance|gas required exceeds|ran out of gas|out of gas|exceeds (the )?(block |transaction )?gas (limit|cap)/i.test(String(message ?? ""));
}

function fmt(n) {
  return BigInt(n).toLocaleString("en-US");
}

/** Parse a gas value as JSON-RPC carries it (hex quantity) or as a user gives it (number, bigint, decimal string). */
export function toGas(v) {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "bigint") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 0) throw new Error(`invalid gas value ${v}`);
    return BigInt(Math.trunc(v));
  }
  if (typeof v === "string") return BigInt(v.trim());
  throw new Error(`invalid gas value ${String(v)}`);
}

/**
 * Normalize a cap setting: `undefined` means the default cap, `false` disables the guard.
 * @returns {bigint|undefined} undefined when the guard is off
 */
export function resolveCap(setting) {
  if (setting === false) return undefined;
  if (setting === undefined || setting === null || setting === true) return BigInt(QORE_TX_GAS_CAP);
  let cap;
  try {
    cap = toGas(setting);
  } catch {
    cap = -1n;
  }
  if (cap <= 0n) throw new Error(`qorechain.gasCap must be a positive integer or false, got ${String(setting)}`);
  return cap;
}

/** Throws {@link QoreGasCapError} when `gas` is above `cap`. */
export function assertGasWithinCap(gas, cap, ctx = {}) {
  const g = toGas(gas);
  if (g === undefined || cap === undefined) return;
  if (g > cap) throw new QoreGasCapError({ gas: g, cap, ...ctx });
}

/** The gas limit carried by a signed raw transaction (hex), or undefined if it cannot be parsed. */
export function gasOfRawTransaction(raw) {
  try {
    const tx = parseTransaction(raw);
    return tx.gas;
  } catch {
    return undefined;
  }
}

/**
 * Check one JSON-RPC request. Returns the gas it carries (or undefined).
 * Covers eth_sendTransaction / eth_signTransaction (gas field) and
 * eth_sendRawTransaction (decoded from the signed bytes).
 */
export function checkRequest(request, cap, ctx = {}) {
  if (cap === undefined || !request || typeof request.method !== "string") return undefined;
  const params = Array.isArray(request.params) ? request.params : [];
  switch (request.method) {
    case "eth_sendTransaction":
    case "eth_signTransaction": {
      const gas = toGas(params[0]?.gas ?? params[0]?.gasLimit);
      assertGasWithinCap(gas, cap, { ...ctx, method: request.method });
      return gas;
    }
    case "eth_sendRawTransaction": {
      const gas = gasOfRawTransaction(params[0]);
      assertGasWithinCap(gas, cap, { ...ctx, method: request.method });
      return gas;
    }
    default:
      return undefined;
  }
}
