// Live demo on QoreChain testnet (diana) with Hardhat 3 + @qorechain/hardhat-plugin.
//   eval "$(node ../../scripts/qore-account.mjs env hh)"   # throwaway key, PQC registered, window open
//   npx hardhat run scripts/diana-demo.js --network qoreDiana
import fs from "node:fs";
import hre from "hardhat";

const conn = await hre.network.getOrCreate();
const { ethers, qore } = conn;
const [signer] = await ethers.getSigners();
const me = await signer.getAddress();
const out = { network: conn.networkName, chainId: await qore.chainId(), account: me, qorAccount: qore.qorAddress(me), txs: {} };
const fee = { maxFeePerGas: ethers.parseUnits("150", "gwei"), maxPriorityFeePerGas: ethers.parseUnits("1", "gwei") };

const status = await qore.status();
out.status = { txGasCap: status.txGasCap, crossVmCallback: status.crossVmCallback, active: Object.entries(status.precompiles).filter(([, v]) => v).map(([k]) => k) };
console.log("chain", out.chainId, "gas cap", status.txGasCap, "active precompiles:", out.status.active.join(", "));

const win = await qore.evmWindow(me);
console.log("window live:", win.live, "remaining txs", String(win.remainingTxs), "remaining value", String(win.remainingValue), "uqor");

// Precompiles over eth_call (no window used)
const ks = await qore.pqcKeyStatus(me);
const rl = await qore.rlConsensusParams();
out.precompileReads = { pqcKeyStatus: { registered: ks.registered, algorithmId: ks.algorithmId, pubkeyBytes: (ks.pubkey.length - 2) / 2, possessionProven: ks.possessionProven }, rlConsensusParams: Object.fromEntries(Object.entries(rl).map(([k, v]) => [k, String(v)])) };
console.log("pqcKeyStatus(me):", out.precompileReads.pqcKeyStatus);
console.log("rlConsensusParams:", out.precompileReads.rlConsensusParams);

// 1. Deploy + call
const Counter = await ethers.getContractFactory("Counter");
const counter = await Counter.deploy(41n, fee);
await counter.waitForDeployment();
out.counter = await counter.getAddress();
out.txs.deployCounter = counter.deploymentTransaction().hash;
console.log("Counter deployed at", out.counter, "tx", out.txs.deployCounter);
const inc = await counter.increment(fee);
const incRcpt = await inc.wait();
out.txs.increment = inc.hash;
out.counterNumber = String(await counter.number());
console.log("increment tx", inc.hash, "status", incRcpt.status, "number =", out.counterNumber);

// 2. A contract that reads the precompiles in a transaction
const probe = await (await ethers.getContractFactory("QoreProbe")).deploy(fee);
await probe.waitForDeployment();
out.probe = await probe.getAddress();
out.txs.deployProbe = probe.deploymentTransaction().hash;
const p = await probe.probe(me, fee);
const pr = await p.wait();
out.txs.probe = p.hash;
const ev = pr.logs.map((l) => probe.interface.parseLog(l)).find((x) => x?.name === "Probed");
out.probeEvent = ev ? Object.fromEntries(Object.entries(ev.args.toObject()).map(([k, v]) => [k, String(v)])) : null;
console.log("probe tx", p.hash, "event", out.probeEvent);

// 3. The gas-cap guard: an explicit limit above the cap, and a call that needs more than the cap
const blockBefore = await ethers.provider.getBlockNumber();
const nonceBefore = await ethers.provider.getTransactionCount(me);
out.guard = {};
try {
  await counter.increment({ ...fee, gasLimit: 16_777_217n });
  out.guard.explicit = "NOT REFUSED";
} catch (e) {
  out.guard.explicit = e.message.split("\n")[0];
}
try {
  await counter.burn(800n, fee);
  out.guard.estimated = "NOT REFUSED";
} catch (e) {
  out.guard.estimated = e.message.split("\n")[0];
}
out.guard.nonceUnchanged = (await ethers.provider.getTransactionCount(me)) === nonceBefore;
console.log("guard (explicit 16,777,217):", out.guard.explicit);
console.log("guard (burn 800, estimated):", out.guard.estimated);
console.log("nonce unchanged after both:", out.guard.nonceUnchanged, "(block was", blockBefore, ")");

const w2 = await qore.evmWindow(me);
out.windowAfter = { usedTxs: String(w2.usedTxs), usedValue: String(w2.usedValue), remainingTxs: String(w2.remainingTxs) };
fs.writeFileSync(new URL("../diana-run.json", import.meta.url), JSON.stringify(out, null, 2));
console.log("written diana-run.json");
