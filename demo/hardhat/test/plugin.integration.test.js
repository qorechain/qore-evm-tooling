// End-to-end test of @qorechain/hardhat-plugin inside a real Hardhat 3 project,
// on a local simulated network with QoreChain's testnet chain id (9800).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHardhatRuntimeEnvironment } from "hardhat/hre";
import config from "../hardhat.config.js";
import { startMockExplorer } from "@qorechain/hardhat-plugin/mock/etherscan-mock.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let hre;
let conn;
let mock;
before(async () => {
  // As if run with --network qoreSim: the tasks connect to the selected network.
  hre = await createHardhatRuntimeEnvironment(config, { network: "qoreSim" }, root);
  await hre.tasks.getTask("build").run({ quiet: true });
  conn = await hre.network.getOrCreate();
  assert.equal(conn.networkName, "qoreSim");
  mock = await startMockExplorer();
});
after(async () => {
  await mock?.close();
});

test("presets are in the resolved config", () => {
  const n = hre.config.networks;
  assert.equal(n.qoreDiana.chainId, 9800);
  assert.equal(n.qoreMainnet.chainId, 9801);
  assert.equal(n.qoreLocal.chainId, 9800);
  assert.equal(hre.config.qorechain.gasCap, 16_777_216);
  assert.equal(hre.config.chainDescriptors.get(9800n)?.name ?? hre.config.chainDescriptors[9800]?.name, "QoreChain Testnet");
});

test("deploy and call work under the cap", async () => {
  const counter = await conn.ethers.deployContract("Counter", [41n]);
  await counter.waitForDeployment();
  await (await counter.increment()).wait();
  assert.equal(await counter.number(), 42n);
});

test("guard refuses an explicit gas limit above the cap (deploy and call)", async () => {
  const Counter = await conn.ethers.getContractFactory("Counter");
  await assert.rejects(Counter.deploy(1n, { gasLimit: 16_777_217n }), /QoreChain gas-cap guard: .*16,777,217 gas.*cap of 16,777,216/s);
  const counter = await conn.ethers.deployContract("Counter", [0n]);
  await assert.rejects(counter.increment({ gasLimit: 30_000_000n }), /QoreChain gas-cap guard/);
  // exactly the cap is allowed
  await (await counter.increment({ gasLimit: 16_777_216n })).wait();
  assert.equal(await counter.number(), 1n);
});

test("guard refuses an auto-estimated transaction that needs more than the cap", async () => {
  const counter = await conn.ethers.deployContract("Counter", [0n]);
  // ~800 fresh SSTOREs need about 18M gas: the node's estimate goes above the cap. Depending on
  // where it is caught (the plugin's own fill, or ethers' estimate bounded by the simulated block
  // gas limit), the call must fail before anything is mined.
  const before = await conn.provider.request({ method: "eth_blockNumber" });
  await assert.rejects(counter.burn(800n), /QoreChain gas-cap guard: the transaction needs more gas than the per-transaction cap/);
  const after = await conn.provider.request({ method: "eth_blockNumber" });
  assert.equal(before, after, "nothing was mined");
});

test("connection.qore helpers are attached", async () => {
  assert.equal(conn.qore.gasCap, 16_777_216);
  assert.equal(await conn.qore.chainId(), 9800);
  assert.match(conn.qore.qorAddress("0x6b35F7845F3c7410f90B8b3f3C5e20420551D2fD"), /^qor1/);
  // The simulated network has no QoreChain precompiles: readers say so instead of decoding nothing.
  await assert.rejects(conn.qore.rlConsensusParams(), (e) => e.code === "QORE_PRECOMPILE_INACTIVE");
  assert.throws(() => conn.qore.assertGasWithinCap(17_000_000), /gas-cap guard/);
  const data = conn.qore.crossVmCallData({ targetContract: "qor1x", payload: { ping: {} } });
  assert.ok(data.startsWith("0x3c11078c"));
});

test("qore verify task: constructor args from the creation tx, against the mock explorer", async () => {
  const counter = await conn.ethers.deployContract("Counter", [7n]);
  await counter.waitForDeployment();
  const address = await counter.getAddress();
  const deployTx = counter.deploymentTransaction().hash;
  const verify = hre.tasks.getTask(["qore", "verify"]);
  const res = await verify.run({ address, contract: "contracts/Counter.sol:Counter", deployTx, apiUrl: mock.url, apiKey: "k" });
  assert.equal(res.status, "pass");
  const post = mock.requests.find((r) => r.method === "POST");
  assert.equal(post.fields.contractname, "project/contracts/Counter.sol:Counter");
  assert.match(post.fields.compilerversion, /^v0\.8\.28\+commit\.[0-9a-f]{8}$/);
  assert.equal(post.fields.constructorArguements, "0".repeat(63) + "7");
  assert.equal(post.path, "/api/etherscan/testnet");
  assert.equal(post.fields.creationTxHash, deployTx, "QoreChain extension: the explorer checks the args against the creation tx");
  // and again: already verified
  const again = await verify.run({ address, contract: "Counter", constructorArgs: "[7]", apiUrl: mock.url, apiKey: "k" });
  assert.equal(again.status, "already");
});

test("qore verify task refuses an address without code; default explorer URL per network", async () => {
  const verify = hre.tasks.getTask(["qore", "verify"]);
  await assert.rejects(verify.run({ address: "0x000000000000000000000000000000000000dEaD", contract: "Counter", apiUrl: mock.url }), /no contract code/);
  const d = hre.config.chainDescriptors.get?.(9800n) ?? hre.config.chainDescriptors[9800];
  assert.equal(d.blockExplorers.etherscan.apiUrl, "https://explore.qore.network/api/etherscan/testnet");
});
