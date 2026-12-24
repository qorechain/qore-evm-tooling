import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startMockExplorer } from "../mock/etherscan-mock.js";
import { EtherscanClient, EtherscanApiError, constructorArgsFromCreationInput, normalizeCompilerVersion } from "../src/etherscan.js";
import { encodeConstructorArgs } from "../src/verify.js";

const INPUT = { language: "Solidity", sources: { "contracts/Counter.sol": { content: "contract Counter {}" } }, settings: {} };
const ADDR = "0x1111111111111111111111111111111111111111";
let mock;
before(async () => {
  mock = await startMockExplorer({ requireApiKey: "secret" });
});
after(async () => mock.close());

const quick = { intervalMs: 1, timeoutMs: 2000 };

test("submit, poll (pending then pass), getsourcecode", async () => {
  const c = new EtherscanClient({ apiUrl: mock.url, apiKey: "secret", chainId: 9800 });
  assert.equal((await c.getSourceCode(ADDR)).verified, false);
  const { guid } = await c.verifySourceCode({ address: ADDR, standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "0.8.28+commit.7893614a", constructorArgs: "0x" + "00".repeat(32) });
  assert.match(guid, /^mockguid/);
  const first = await c.checkVerifyStatus(guid);
  assert.equal(first.state, "pending");
  const res = await c.waitForVerification(guid, quick);
  assert.equal(res.state, "pass");
  assert.equal((await c.getSourceCode(ADDR)).verified, true);
  // second submission: already verified
  const again = await c.verifySourceCode({ address: ADDR, standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a" });
  assert.equal(again.alreadyVerified, true);

  const post = mock.requests.find((r) => r.method === "POST");
  assert.equal(post.path, "/api/etherscan/testnet");
  assert.equal(post.query.chainid, undefined, "the per-network path names the chain");
  assert.equal(post.query.module, "contract");
  assert.equal(post.query.action, "verifysourcecode");
  assert.equal(post.contentType, "application/x-www-form-urlencoded");
  assert.equal(post.fields.apikey, "secret");
  assert.equal(post.fields.codeformat, "solidity-standard-json-input");
  assert.equal(post.fields.compilerversion, "v0.8.28+commit.7893614a");
  assert.equal(post.fields.constructorArguements, "00".repeat(32), "args sent without 0x");
  assert.equal(post.fields.contractname, "contracts/Counter.sol:Counter");
});

test("v2-style /api gets chainid; creationTxHash is sent; a chain mismatch is refused", async () => {
  const v2 = new EtherscanClient({ apiUrl: mock.v2Url, apiKey: "secret", chainId: 9801 });
  const addr = "0x4444444444444444444444444444444444444444";
  const tx = "0x" + "ab".repeat(32);
  const { guid } = await v2.verifySourceCode({ address: addr, standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a", creationTxHash: tx });
  assert.equal(guid.length, 50);
  const post = mock.requests.filter((r) => r.method === "POST").at(-1);
  assert.equal(post.query.chainid, "9801");
  assert.equal(post.fields.creationTxHash, tx);
  assert.equal((await v2.waitForVerification(guid, quick)).state, "pass");
  const src = await new EtherscanClient({ apiUrl: mock.urlFor(9801), apiKey: "secret" }).getSourceCode(addr);
  assert.equal(src.entry.ConstructorArgumentsChecked, "1");
  assert.equal((await new EtherscanClient({ apiUrl: mock.urlFor(9800), apiKey: "secret" }).getSourceCode(addr)).verified, false, "verification is per network");
  const wrong = new EtherscanClient({ apiUrl: `${mock.urlFor(9800)}?chainid=9801`, apiKey: "secret" });
  await assert.rejects(wrong.verifySourceCode({ address: addr, standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a" }), /does not match/);
  assert.equal(normalizeCompilerVersion("vyper:0.4.3"), "vyper:0.4.3");
});

test("bad API key and failed verification surface as errors", async () => {
  const bad = new EtherscanClient({ apiUrl: mock.url, apiKey: "wrong" });
  await assert.rejects(
    bad.verifySourceCode({ address: ADDR.replace(/1$/, "2"), standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a" }),
    (e) => e instanceof EtherscanApiError && /Invalid API Key/.test(e.message),
  );
  const c = new EtherscanClient({ apiUrl: mock.url, apiKey: "secret" });
  const { guid } = await c.verifySourceCode({ address: "0x3333333333333333333333333333333333333333", standardJsonInput: INPUT, contractName: "contracts/Missing.sol:Missing", compilerVersion: "v0.8.28+commit.7893614a" });
  const res = await c.waitForVerification(guid, quick);
  assert.equal(res.state, "fail");
  assert.match(res.message, /not in the standard JSON input/);
});

test("non-JSON and HTTP errors", async () => {
  const c = new EtherscanClient({ apiUrl: "http://127.0.0.1:9/api", fetch: async () => new Response("<html>bad gateway</html>", { status: 502 }) });
  await assert.rejects(c.checkVerifyStatus("x"), /HTTP 502 with non-JSON/);
});

test("compiler version and constructor args helpers", () => {
  assert.equal(normalizeCompilerVersion("0.8.28+commit.7893614a"), "v0.8.28+commit.7893614a");
  assert.equal(normalizeCompilerVersion("v0.8.28+commit.7893614a"), "v0.8.28+commit.7893614a");
  assert.equal(constructorArgsFromCreationInput("0x6080aa" + "00".repeat(31) + "2a", "0x6080aa"), "00".repeat(31) + "2a");
  assert.throws(() => constructorArgsFromCreationInput("0x6080bb", "0x6080aa"), /does not start with/);
  const abi = [{ type: "constructor", inputs: [{ name: "start", type: "uint256" }, { name: "owner", type: "address" }] }];
  assert.equal(encodeConstructorArgs(abi, [42, ADDR]), "000000000000000000000000000000000000000000000000000000000000002a" + "0000000000000000000000001111111111111111111111111111111111111111");
  assert.equal(encodeConstructorArgs([], []), "");
  assert.throws(() => encodeConstructorArgs(abi, [1]), /takes 2 argument/);
});

// ---- explorer v1 rules (explorer commit aee3e15) ----

test("v1: getsourcecode OptimizationUsed/Runs are numeric strings, verified and unverified", async () => {
  const c = new EtherscanClient({ apiUrl: mock.urlFor(9800), apiKey: "secret" });
  const none = await c.getSourceCode("0x5555555555555555555555555555555555555555");
  assert.equal(none.verified, false);
  assert.equal(none.entry.OptimizationUsed, "0");
  assert.equal(none.entry.Runs, "0");
  const addr = "0x6666666666666666666666666666666666666666";
  const { guid } = await c.verifySourceCode({ address: addr, standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a" });
  await c.waitForVerification(guid, quick);
  const got = await c.getSourceCode(addr);
  assert.ok(["0", "1"].includes(got.entry.OptimizationUsed));
  assert.match(got.entry.Runs, /^\d+$/);
});

test("v1: contractname with ../ path is accepted", async () => {
  const c = new EtherscanClient({ apiUrl: mock.urlFor(9800), apiKey: "secret" });
  const input = { language: "Solidity", sources: { "../hardhat/contracts/Counter.sol": { content: "contract Counter {}" } }, settings: {} };
  const addr = "0x7777777777777777777777777777777777777777";
  const { guid } = await c.verifySourceCode({ address: addr, standardJsonInput: input, contractName: "../hardhat/contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a" });
  assert.equal((await c.waitForVerification(guid, quick)).state, "pass");
});

test("v1: verification is per network; mismatching chainid refused", async () => {
  const addr = "0x8888888888888888888888888888888888888888";
  const t = new EtherscanClient({ apiUrl: mock.urlFor(9800), apiKey: "secret" });
  const { guid } = await t.verifySourceCode({ address: addr, standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a" });
  await t.waitForVerification(guid, quick);
  assert.equal((await t.getSourceCode(addr)).verified, true);
  assert.equal((await new EtherscanClient({ apiUrl: mock.urlFor(9801), apiKey: "secret" }).getSourceCode(addr)).verified, false);
  // a testnet GUID polled on the mainnet endpoint is unknown there
  assert.equal((await new EtherscanClient({ apiUrl: mock.urlFor(9801), apiKey: "secret" }).checkVerifyStatus(guid)).state, "fail");
  const wrong = new EtherscanClient({ apiUrl: `${mock.urlFor(9801)}?chainid=9800`, apiKey: "secret" });
  await assert.rejects(wrong.getSourceCode(addr).then((r) => { if (!r.entry) throw new Error(String(r.body.result)); }), /does not match/);
});

test("v1: submit-only rate limit; client retries 429 on submit, polls and reads never limited", async () => {
  const m = await startMockExplorer({ submitLimit: 2, submitWindowMs: 60_000 });
  try {
    const c = new EtherscanClient({ apiUrl: m.urlFor(9800), apiKey: "any" });
    const sub = (i) => ({ address: `0x${String(i).padStart(40, "9")}`, standardJsonInput: INPUT, contractName: "contracts/Counter.sol:Counter", compilerVersion: "v0.8.28+commit.7893614a" });
    const g1 = (await c.verifySourceCode(sub(1))).guid;
    await c.verifySourceCode(sub(2));
    // third submit is limited: with no retries the client throws a clear error
    await assert.rejects(c.verifySourceCode(sub(3), { retries: 0 }), (e) => e instanceof EtherscanApiError && e.httpStatus === 429 && /rate limit/.test(e.message));
    // polls and reads keep working while submits are limited
    for (let i = 0; i < 10; i++) await c.checkVerifyStatus(g1);
    for (let i = 0; i < 10; i++) await c.getSourceCode(sub(1).address);
    // with retries, the client waits and sends again (the window is lifted between tries here)
    const waits = [];
    const res = await c.verifySourceCode(sub(4), {
      retries: 2,
      baseDelayMs: 5,
      onRetry: (r) => waits.push(r),
      sleep: async () => m.resetLimits(),
    });
    assert.equal(waits.length, 1);
    assert.equal(res.guid.length, 50);
    const posts = m.requests.filter((r) => r.fields.action === "verifysourcecode" || r.query.action === "verifysourcecode");
    assert.equal(posts.length, 5, "1, 2, 3 (limited), 4 (limited), 4 (accepted)");
  } finally {
    await m.close();
  }
});
