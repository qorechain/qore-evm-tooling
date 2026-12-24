// The gas-cap guard against the live network: nothing here is sent or spent.
//   npx hardhat run scripts/guard-demo.js --network qoreDiana
import fs from "node:fs";
import hre from "hardhat";

const conn = await hre.network.getOrCreate();
const { ethers } = conn;
const run = JSON.parse(fs.readFileSync(new URL("../diana-run.json", import.meta.url), "utf8"));
const counter = await ethers.getContractAt("Counter", run.counter);
const [me] = await ethers.getSigners();
const addr = await me.getAddress();
const nonce = await ethers.provider.getTransactionCount(addr);
const out = {};
const attempt = async (label, fn) => {
  try {
    await fn();
    out[label] = "NOT REFUSED";
  } catch (e) {
    out[label] = `${e.code ?? e.name}: ${e.message.split("\n")[0]}`;
  }
  console.log(`${label}:\n  ${out[label]}`);
};
await attempt("increment with gasLimit 16,777,217", () => counter.increment({ gasLimit: 16_777_217n }));
await attempt("deploy with gasLimit 20,000,000", async () => (await ethers.getContractFactory("Counter")).deploy(1n, { gasLimit: 20_000_000n }));
await attempt("burn(800), gas estimated", () => counter.burn(800n));
out.nonceUnchanged = (await ethers.provider.getTransactionCount(addr)) === nonce;
console.log("nonce unchanged:", out.nonceUnchanged);
fs.writeFileSync(new URL("../diana-guard.json", import.meta.url), JSON.stringify(out, null, 2));
