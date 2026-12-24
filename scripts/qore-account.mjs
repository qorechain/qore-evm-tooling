#!/usr/bin/env node
// Throwaway diana (testnet) EVM accounts for the Hardhat / Foundry demos.
//
// One eth_secp256k1 key is the same account on both lanes (0x... and qor1...).
// Before the EVM lane admits its transactions it needs, on the native lane:
//   1. testnet QOR on the account   (from the testnet faucet)
//   2. a registered ML-DSA-87 key, with proof of possession (register)
//   3. a live EVM authorisation window (window)
//
// Commands:
//   node qore-account.mjs new <name>
//   node qore-account.mjs register <name>
//   node qore-account.mjs window <name> [blocks] [maxTxs] [maxValueUqor]
//   node qore-account.mjs close <name>
//   node qore-account.mjs status <name>
//   node qore-account.mjs env <name>              (prints `export QORE_PRIVATE_KEY=...` for eval; never logged elsewhere)
//
// Diana only. Keys live in ../.keys/<name>.json (mode 600, gitignored). Secrets are never printed
// except by `env`, whose output is meant for `eval "$(...)"`.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";
import { StargateClient } from "@cosmjs/stargate";
import {
  deriveUnifiedAccount,
  EthNativeSigner,
  buildRegisterPqcKeyMsg,
  signProofOfPossession,
  verifyProofOfPossession,
  openEvmWindowMsg,
  fetchPqcStatus,
} from "@qorechain/sdk";
import { evmWindowStatus, CLOSE_EVM_WINDOW_TYPE_URL } from "@qorechain/evm";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KEYS = path.resolve(HERE, "..", ".keys");
const CHAIN_ID = "qorechain-diana";
const REST = "https://api-testnet.qore.host";
// Reads rotate over both testnet endpoint sets (same chain) and back off on 429/5xx (the public
// edge rate-limits per IP). Broadcasts are never retried: a sent transaction is followed by its hash.
const READ_RESTS = ["https://api-testnet.qore.host", "https://api-testnet-2.qore.host"];
let readIdx = 0;
const RPC = "https://rpc-testnet.qore.host";
const GAS_PRICE_UQOR = 0.1; // diana min_gas_price

const UA = { "User-Agent": "curl/8" };
const restFetch = (url, init = {}) => fetch(url, { ...init, headers: { ...UA, ...(init.headers ?? {}) } });

function keyPath(name) {
  if (!/^[a-z0-9-]{1,32}$/.test(name)) throw new Error("name: lowercase letters, digits, hyphens");
  return path.join(KEYS, `${name}.json`);
}
function loadKey(name) {
  return JSON.parse(fs.readFileSync(keyPath(name), "utf8"));
}
function writeSecret(file, obj) {
  fs.mkdirSync(KEYS, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}
async function getJson(url) {
  let last;
  for (let attempt = 0; attempt < 6; attempt++) {
    const base = READ_RESTS[readIdx++ % READ_RESTS.length];
    const u = url.startsWith(REST) ? base + url.slice(REST.length) : url;
    const r = await restFetch(u);
    if (r.ok) return r.json();
    last = `HTTP ${r.status} from ${u}`;
    if (r.status !== 429 && r.status < 500) break;
    await new Promise((res) => setTimeout(res, Math.min(30000, 1000 * 2 ** attempt) + Math.random() * 500));
  }
  throw new Error(last);
}
async function accountSeq(address) {
  const j = await getJson(`${REST}/cosmos/auth/v1beta1/accounts/${address}`);
  const a = j.account.base_account ?? j.account;
  return { accountNumber: BigInt(a.account_number), sequence: BigInt(a.sequence ?? 0) };
}
async function balanceUqor(address) {
  const j = await getJson(`${REST}/cosmos/bank/v1beta1/balances/${address}/by_denom?denom=uqor`);
  return BigInt(j.balance?.amount ?? 0);
}
function fee(gas) {
  return { amount: [{ denom: "uqor", amount: String(Math.ceil(gas * GAS_PRICE_UQOR)) }], gas: String(gas) };
}
async function unified(name) {
  const k = loadKey(name);
  return deriveUnifiedAccount(k.mnemonic, 0);
}

async function cmdNew(name) {
  const file = keyPath(name);
  if (fs.existsSync(file)) throw new Error(`${file} exists`);
  const w = Wallet.createRandom();
  const acct = await deriveUnifiedAccount(w.mnemonic.phrase, 0);
  if (acct.evm.toLowerCase() !== w.address.toLowerCase()) throw new Error("derivation mismatch (ethers vs SDK)");
  writeSecret(file, { mnemonic: w.mnemonic.phrase, privateKey: w.privateKey, evm: acct.evm, cosmos: acct.cosmos, created: new Date().toISOString(), network: CHAIN_ID });
  console.log(JSON.stringify({ name, evm: acct.evm, cosmos: acct.cosmos }, null, 2));
}

async function transport() {
  return StargateClient.connect(RPC);
}

async function cmdRegister(name) {
  const acct = await unified(name);
  const status = await fetchPqcStatus({ rest: REST, address: acct.cosmos, fetch: restFetch });
  if (status.registered) {
    console.log(JSON.stringify({ alreadyRegistered: true, address: acct.cosmos }));
    return;
  }
  // Sign the proof of possession explicitly and check it locally before sending.
  const proofOfPossession = signProofOfPossession({ chainId: CHAIN_ID, account: acct.cosmos, keypair: acct.pqc });
  if (!verifyProofOfPossession({ chainId: CHAIN_ID, account: acct.cosmos, publicKey: acct.pqc.publicKey, algorithmId: 1, proof: proofOfPossession })) {
    throw new Error("local proof of possession check failed");
  }
  const msg = buildRegisterPqcKeyMsg(acct.cosmos, { pqcKeypair: acct.pqc, chainId: CHAIN_ID, keyType: "hybrid", proofOfPossession });
  if (!msg.value.proofOfPossession?.length) throw new Error("registration message carries no proof of possession");
  const signer = new EthNativeSigner(acct, { signMode: "classical", rest: REST, fetch: restFetch });
  const seq = await accountSeq(acct.cosmos);
  const t = await transport();
  const res = await signer.signAndBroadcast(t, { chainId: CHAIN_ID, messages: [msg], fee: fee(450_000), ...seq });
  t.disconnect();
  console.log(JSON.stringify({ registered: acct.cosmos, txHash: res.transactionHash, gasUsed: String(res.gasUsed ?? "") }, null, 2));
}

async function cmdWindow(name, blocks = "600", maxTxs = "10", maxValue = "300000") {
  const acct = await unified(name);
  const msg = openEvmWindowMsg({ sender: acct.cosmos, blocks: BigInt(blocks), maxTxs: BigInt(maxTxs), maxValue: BigInt(maxValue), unscoped: true });
  const signer = new EthNativeSigner(acct, { signMode: "hybrid", rest: REST, fetch: restFetch });
  const seq = await accountSeq(acct.cosmos);
  const t = await transport();
  const res = await signer.signAndBroadcast(t, { chainId: CHAIN_ID, messages: [msg], fee: fee(400_000), ...seq });
  t.disconnect();
  console.log(JSON.stringify({ windowOpened: acct.cosmos, blocks, maxTxs, maxValueUqor: maxValue, txHash: res.transactionHash, gasUsed: String(res.gasUsed ?? "") }, null, 2));
}

async function cmdClose(name) {
  const acct = await unified(name);
  const msg = { typeUrl: CLOSE_EVM_WINDOW_TYPE_URL, value: { sender: acct.cosmos } };
  const signer = new EthNativeSigner(acct, { signMode: "hybrid", rest: REST, fetch: restFetch });
  const seq = await accountSeq(acct.cosmos);
  const t = await transport();
  const res = await signer.signAndBroadcast(t, { chainId: CHAIN_ID, messages: [msg], fee: fee(300_000), ...seq });
  t.disconnect();
  console.log(JSON.stringify({ windowClosed: acct.cosmos, txHash: res.transactionHash }, null, 2));
}

async function cmdStatus(name) {
  const k = loadKey(name);
  const [bal, pqc] = await Promise.all([balanceUqor(k.cosmos), fetchPqcStatus({ rest: REST, address: k.cosmos, fetch: restFetch })]);
  let window;
  try {
    window = await evmWindowStatus({ rest: REST, address: k.cosmos, fetch: restFetch });
  } catch (e) {
    window = { error: String(e.message ?? e) };
  }
  console.log(JSON.stringify({ name, evm: k.evm, cosmos: k.cosmos, balanceUqor: bal.toString(), pqcRegistered: pqc.registered, window }, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

function cmdEnv(name) {
  const k = loadKey(name);
  process.stdout.write(`export QORE_PRIVATE_KEY=${k.privateKey}\nexport QORE_ADDRESS=${k.evm}\n`);
}

const [cmd, ...args] = process.argv.slice(2);
const table = { new: cmdNew, register: cmdRegister, window: cmdWindow, close: cmdClose, status: cmdStatus, env: cmdEnv };
if (!table[cmd]) {
  console.error("usage: qore-account.mjs <new|register|window|close|status|env> <name> [...]");
  process.exit(2);
}
Promise.resolve(table[cmd](...args)).catch((e) => {
  console.error(`error: ${e?.message ?? e}`);
  if (e?.transactionHash) console.error(`txHash: ${e.transactionHash}`);
  process.exit(1);
});
