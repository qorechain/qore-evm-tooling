import { test } from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { QoreGasCapError, assertGasWithinCap, checkRequest, resolveCap, toGas, gasOfRawTransaction } from "../src/gas-guard.js";
import { QORE_TX_GAS_CAP } from "../src/constants.js";

// A throwaway, well-known test key (Hardhat default account 0); never funded on QoreChain.
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const CAP = BigInt(QORE_TX_GAS_CAP);

test("cap default, explicit and off", () => {
  assert.equal(QORE_TX_GAS_CAP, 16_777_216);
  assert.equal(resolveCap(undefined), CAP);
  assert.equal(resolveCap(30_000_000), 30_000_000n);
  assert.equal(resolveCap(false), undefined);
  assert.throws(() => resolveCap(0), /positive integer/);
  assert.throws(() => resolveCap(-5), /positive integer/);
});

test("toGas parses hex, decimal, number, bigint", () => {
  assert.equal(toGas("0x1000000"), 16_777_216n);
  assert.equal(toGas("21000"), 21000n);
  assert.equal(toGas(21000), 21000n);
  assert.equal(toGas(5n), 5n);
  assert.equal(toGas(undefined), undefined);
});

test("exactly the cap passes, one above fails with a clear message", () => {
  assert.doesNotThrow(() => assertGasWithinCap(CAP, CAP));
  const err = assert.throws(() => assertGasWithinCap(CAP + 1n, CAP, { network: "qoreDiana", chainId: 9800 }), QoreGasCapError);
  assert.throws(
    () => assertGasWithinCap(CAP + 1n, CAP, { network: "qoreDiana", chainId: 9800 }),
    (e) =>
      e instanceof QoreGasCapError &&
      e.code === "QORE_GAS_CAP_EXCEEDED" &&
      /16,777,217 gas/.test(e.message) &&
      /cap of 16,777,216/.test(e.message) &&
      /network "qoreDiana", chain 9800/.test(e.message) &&
      /Nothing was sent/.test(e.message),
  );
  void err;
});

test("checkRequest: eth_sendTransaction gas field", () => {
  assert.equal(checkRequest({ method: "eth_sendTransaction", params: [{ gas: "0x5208" }] }, CAP), 21000n);
  assert.throws(() => checkRequest({ method: "eth_sendTransaction", params: [{ gas: "0x1000001" }] }, CAP), QoreGasCapError);
  assert.throws(() => checkRequest({ method: "eth_signTransaction", params: [{ gasLimit: 30_000_000 }] }, CAP), QoreGasCapError);
  // no gas: nothing to check here (the hook fills it first)
  assert.equal(checkRequest({ method: "eth_sendTransaction", params: [{}] }, CAP), undefined);
  // other methods untouched; guard off checks nothing
  assert.equal(checkRequest({ method: "eth_call", params: [{ gas: "0xffffffff" }] }, CAP), undefined);
  assert.equal(checkRequest({ method: "eth_sendTransaction", params: [{ gas: "0xffffffff" }] }, undefined), undefined);
});

test("checkRequest: signed raw transactions (EIP-1559 and legacy)", async () => {
  const acct = privateKeyToAccount(KEY);
  const base = { chainId: 9800, nonce: 0, to: "0x0000000000000000000000000000000000000001", value: 0n };
  const big = await acct.signTransaction({ ...base, type: "eip1559", gas: 20_000_000n, maxFeePerGas: 200_000_000_000n, maxPriorityFeePerGas: 1n });
  const ok = await acct.signTransaction({ ...base, type: "eip1559", gas: 21_000n, maxFeePerGas: 200_000_000_000n, maxPriorityFeePerGas: 1n });
  const legacy = await acct.signTransaction({ ...base, type: "legacy", gas: CAP + 1n, gasPrice: 200_000_000_000n });
  assert.equal(gasOfRawTransaction(big), 20_000_000n);
  assert.throws(() => checkRequest({ method: "eth_sendRawTransaction", params: [big] }, CAP), QoreGasCapError);
  assert.equal(checkRequest({ method: "eth_sendRawTransaction", params: [ok] }, CAP), 21000n);
  assert.throws(() => checkRequest({ method: "eth_sendRawTransaction", params: [legacy] }, CAP), QoreGasCapError);
  // unparseable bytes are left to the node
  assert.equal(checkRequest({ method: "eth_sendRawTransaction", params: ["0xdeadbeef"] }, CAP), undefined);
});
