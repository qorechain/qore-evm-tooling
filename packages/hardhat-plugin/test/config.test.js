import { test } from "node:test";
import assert from "node:assert/strict";
import { qorechainNetworks, withPresets, validateQoreConfig, resolveQoreConfig, explorerFor } from "../src/config.js";

test("presets: three networks with the right chain ids and URLs", () => {
  const n = qorechainNetworks({ accounts: ["0xkey"] });
  assert.deepEqual(Object.keys(n).sort(), ["qoreDiana", "qoreLocal", "qoreMainnet"]);
  assert.deepEqual(n.qoreDiana, { type: "http", chainId: 9800, url: "https://evm-testnet.qore.host", accounts: ["0xkey"] });
  assert.equal(n.qoreMainnet.chainId, 9801);
  assert.equal(n.qoreMainnet.url, "https://evm.qore.host");
  assert.equal(n.qoreLocal.url, "http://127.0.0.1:8545");
  assert.equal(n.qoreLocal.chainId, 9800);
});

test("withPresets keeps user networks and honours presets: false", () => {
  const mine = { type: "http", url: "http://x", chainId: 9800 };
  const c = withPresets({ networks: { qoreDiana: mine } }, { configVariable: (n) => `var:${n}` });
  assert.equal(c.networks.qoreDiana, mine);
  assert.deepEqual(c.networks.qoreMainnet.accounts, ["var:QORE_PRIVATE_KEY"]);
  assert.equal(withPresets({ qorechain: { presets: false } }).networks, undefined);
});

test("validation: fixed gas above the cap on a guarded network", () => {
  const errs = validateQoreConfig({ qorechain: {}, networks: { d: { type: "http", url: "u", chainId: 9800, gas: 20_000_000 }, other: { type: "http", url: "u", chainId: 1, gas: 20_000_000 } } });
  assert.equal(errs.length, 1);
  assert.deepEqual(errs[0].path, ["networks", "d", "gas"]);
  assert.deepEqual(validateQoreConfig({ qorechain: { gasCap: false }, networks: { d: { type: "http", url: "u", chainId: 9800, gas: 20_000_000 } } }), []);
  assert.equal(validateQoreConfig({ qorechain: { gasCap: "abc" } }).length, 1);
  assert.equal(validateQoreConfig({ qorechain: 5 }).length, 1);
});

test("resolved config and explorer lookup", () => {
  const r = resolveQoreConfig({ explorer: { apiKey: "k", chains: { 9800: { apiUrl: "http://diana/api" } } } }, {});
  assert.equal(r.gasCap, 16777216);
  assert.deepEqual(r.guardChainIds, [9800, 9801]);
  assert.equal(r.rest.qoreDiana, "https://api-testnet.qore.host");
  assert.deepEqual(explorerFor(r, 9800), { apiUrl: "http://diana/api", browserUrl: "https://explore.qore.network", apiKey: "k" });
  assert.equal(explorerFor(r, 9801).apiUrl, "https://explore.qore.network/api/etherscan/mainnet", "per-network path by default");
  const env = resolveQoreConfig({}, { QORE_EXPLORER_API_URL: "http://env/api", QORE_EXPLORER_API_KEY: "ek" });
  assert.equal(explorerFor(env, 9801).apiUrl, "http://env/api");
  assert.equal(explorerFor(env, 9801).apiKey, "ek");
  assert.equal(explorerFor(env, 9801, { apiUrl: "http://cli/api" }).apiUrl, "http://cli/api");
  assert.equal(resolveQoreConfig({ gasCap: false }).gasCap, false);
});
