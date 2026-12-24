// The guard on an HTTP network with local accounts (Hardhat signs, then sends a raw
// transaction), as on diana. The node is a local simulated one that does NOT hold the key,
// so an unsigned eth_sendTransaction reaching it would be refused.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHardhatRuntimeEnvironment } from "hardhat/hre";
import config from "../hardhat.config.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let hre;
let server;
let http;

before(async () => {
  hre = await createHardhatRuntimeEnvironment(config, {}, root);
  await hre.tasks.getTask("build").run({ quiet: true });
  // qoreSimHttp points at 127.0.0.1:8546 (hardhat.config.js)
  server = await hre.network.createServer("qoreSim", "127.0.0.1", 8546);
  await server.listen();
  http = await hre.network.getOrCreate("qoreSimHttp");
  const [me] = await http.ethers.getSigners();
  const accounts = await http.provider.request({ method: "eth_accounts" });
  assert.deepEqual(accounts.map((a) => a.toLowerCase()), [(await me.getAddress()).toLowerCase()]);
  await http.provider.request({ method: "hardhat_setBalance", params: [await me.getAddress(), "0x56BC75E2D63100000"] });
});
after(async () => server?.close());

test("deploy and call over HTTP with local signing", async () => {
  const c = await http.ethers.deployContract("Counter", [1n]);
  await c.waitForDeployment();
  await (await c.increment()).wait();
  assert.equal(await c.number(), 2n);
});

test("guard over HTTP: explicit limit, estimated need, at-cap limit", async () => {
  const c = await http.ethers.deployContract("Counter", [0n]);
  await c.waitForDeployment();
  const [me] = await http.ethers.getSigners();
  const nonce = await http.ethers.provider.getTransactionCount(await me.getAddress());
  await assert.rejects(c.increment({ gasLimit: 16_777_217n }), /QoreChain gas-cap guard: the transaction asks for 16,777,217 gas/);
  await assert.rejects(c.burn(800n), /QoreChain gas-cap guard: the transaction needs more gas than the per-transaction cap/);
  assert.equal(await http.ethers.provider.getTransactionCount(await me.getAddress()), nonce, "nothing sent");
  await (await c.increment({ gasLimit: 16_777_216n })).wait();
  assert.equal(await c.number(), 1n);
});
