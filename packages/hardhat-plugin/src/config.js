// Pure config helpers shared by the config hook, the tasks and the tests.

import { QORE_NETWORKS, QORE_REST_BY_CHAIN, QORE_EXPLORER_BROWSER_URL, QORE_EXPLORER_API_URL, QORE_CHAIN_IDS } from "./constants.js";
import { resolveCap, toGas } from "./gas-guard.js";

/**
 * Network entries for the QoreChain presets, for a Hardhat 3 `networks` block.
 * @param {object} [opts]
 * @param {any[]} [opts.accounts] accounts for every preset (default: the QORE_PRIVATE_KEY config variable)
 * @param {(name: string) => any} [opts.configVariable] Hardhat's configVariable, used for the default accounts
 */
export function qorechainNetworks({ accounts, configVariable } = {}) {
  const acc = accounts ?? (configVariable ? [configVariable("QORE_PRIVATE_KEY")] : undefined);
  const out = {};
  for (const [name, p] of Object.entries(QORE_NETWORKS)) {
    out[name] = { type: "http", chainId: p.chainId, url: p.url, ...(acc ? { accounts: acc } : {}) };
  }
  return out;
}

/** Add the presets the user has not defined (a user entry of the same name always wins). */
export function withPresets(userConfig, { configVariable } = {}) {
  const q = userConfig.qorechain ?? {};
  if (q.presets === false) return userConfig;
  const presets = qorechainNetworks({ accounts: q.accounts, configVariable });
  const networks = { ...(userConfig.networks ?? {}) };
  for (const [name, entry] of Object.entries(presets)) if (!(name in networks)) networks[name] = entry;
  return { ...userConfig, networks };
}

/** Validate the `qorechain` block and the gas settings of guarded networks. Returns Hardhat-style errors. */
export function validateQoreConfig(userConfig) {
  const errors = [];
  const q = userConfig.qorechain;
  if (q === undefined) return errors;
  if (typeof q !== "object" || q === null) return [{ path: ["qorechain"], message: "must be an object" }];
  let cap;
  try {
    cap = resolveCap(q.gasCap);
  } catch (e) {
    errors.push({ path: ["qorechain", "gasCap"], message: e.message });
  }
  if (q.guardChainIds !== undefined && (!Array.isArray(q.guardChainIds) || q.guardChainIds.some((c) => !Number.isInteger(c)))) {
    errors.push({ path: ["qorechain", "guardChainIds"], message: "must be an array of integer chain ids" });
  }
  if (q.explorer !== undefined && (typeof q.explorer !== "object" || q.explorer === null)) {
    errors.push({ path: ["qorechain", "explorer"], message: "must be an object" });
  }
  // A fixed `gas` above the cap on a guarded network can never be sent.
  if (cap !== undefined) {
    const guarded = new Set(q.guardChainIds ?? Object.values(QORE_CHAIN_IDS));
    for (const [name, n] of Object.entries(userConfig.networks ?? {})) {
      if (n?.type !== "http" || typeof n.gas !== "number" && typeof n.gas !== "bigint") continue;
      if (n.chainId !== undefined && !guarded.has(Number(n.chainId))) continue;
      if (toGas(n.gas) > cap) {
        errors.push({ path: ["networks", name, "gas"], message: `fixed gas ${n.gas} is above the QoreChain per-transaction cap of ${cap}` });
      }
    }
  }
  return errors;
}

/** The resolved `config.qorechain`. */
export function resolveQoreConfig(q = {}, env = process.env) {
  const cap = resolveCap(q.gasCap);
  const explorer = q.explorer ?? {};
  const chains = {};
  for (const id of Object.values(QORE_CHAIN_IDS)) {
    const c = explorer.chains?.[id] ?? {};
    chains[id] = {
      apiUrl: c.apiUrl ?? explorer.apiUrl ?? QORE_EXPLORER_API_URL[id],
      browserUrl: c.browserUrl ?? explorer.browserUrl ?? QORE_EXPLORER_BROWSER_URL[id],
    };
  }
  for (const [id, c] of Object.entries(explorer.chains ?? {})) if (!chains[id]) chains[id] = { ...c };
  return {
    gasCap: cap === undefined ? false : Number(cap),
    guardChainIds: q.guardChainIds ?? Object.values(QORE_CHAIN_IDS),
    guardNetworks: q.guardNetworks ?? Object.keys(QORE_NETWORKS),
    rest: { ...Object.fromEntries(Object.entries(QORE_NETWORKS).map(([n, p]) => [n, p.rest])), ...(q.rest ?? {}) },
    explorer: {
      apiKey: explorer.apiKey ?? env.QORE_EXPLORER_API_KEY,
      apiUrlOverride: env.QORE_EXPLORER_API_URL,
      chains,
    },
  };
}

/** Pick the explorer endpoints for a chain id: env override, then config. */
export function explorerFor(resolved, chainId, overrides = {}) {
  const c = resolved.explorer.chains[chainId] ?? {};
  return {
    apiUrl: overrides.apiUrl || resolved.explorer.apiUrlOverride || c.apiUrl,
    browserUrl: overrides.browserUrl || c.browserUrl,
    apiKey: overrides.apiKey || resolved.explorer.apiKey,
  };
}

/** REST endpoint for a network: config by name, then by chain id. */
export function restFor(resolved, networkName, chainId) {
  return resolved.rest[networkName] ?? QORE_REST_BY_CHAIN[Number(chainId)];
}
