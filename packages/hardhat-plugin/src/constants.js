// QoreChain network facts the plugin relies on. Sources: the chain code
// (app/evm_chain_id.go, x/vm/precompiles/addresses.go, docs/EVM_PRECOMPILES.md)
// and the live endpoints (checked 2026-12-22).

/** EIP-7825 per-transaction gas cap, the default from chain v3.3.0 (`evm-tx-gas-cap-eip7825`). */
export const QORE_TX_GAS_CAP = 16_777_216;

export const QORE_CHAIN_IDS = Object.freeze({ testnet: 9800, mainnet: 9801 });

/** Network presets. `qoreLocal` is the repository devnet (docker-compose.devnet.yml), which runs with the testnet EVM chain id. */
export const QORE_NETWORKS = Object.freeze({
  qoreDiana: Object.freeze({
    chainId: 9800,
    url: "https://evm-testnet.qore.host",
    rest: "https://api-testnet.qore.host",
    cosmosChainId: "qorechain-diana",
    label: "QoreChain testnet (diana)",
  }),
  qoreMainnet: Object.freeze({
    chainId: 9801,
    url: "https://evm.qore.host",
    rest: "https://api.qore.host",
    cosmosChainId: "qorechain-vladi",
    label: "QoreChain mainnet",
  }),
  qoreLocal: Object.freeze({
    chainId: 9800,
    url: "http://127.0.0.1:8545",
    rest: "http://127.0.0.1:1317",
    cosmosChainId: "qorechain-devnet",
    label: "QoreChain local devnet",
  }),
});

/** REST endpoint per EVM chain id, for the read-only status queries. */
export const QORE_REST_BY_CHAIN = Object.freeze({ 9800: "https://api-testnet.qore.host", 9801: "https://api.qore.host" });

/** Explorer front-end URLs (tools link to `<browser>/address/<address>#code`). */
export const QORE_EXPLORER_BROWSER_URL = Object.freeze({ 9800: "https://explore.qore.network", 9801: "https://explore.qore.network" });

/**
 * The explorer's Etherscan-compatible API, one path per network (explorer API shape v1,
 * 2026-12-22). The per-network path is used rather than `/api?chainid=`, because some tools
 * rebuild the query string and drop `chainid`. Not deployed yet: until it is, it answers
 * "not enabled". Override with `qorechain.explorer` or QORE_EXPLORER_API_URL.
 */
export const QORE_EXPLORER_API_URL = Object.freeze({
  9800: "https://explore.qore.network/api/etherscan/testnet",
  9801: "https://explore.qore.network/api/etherscan/mainnet",
});

/**
 * QoreChain precompiles, with the exact spelling x/vm matches in
 * `active_static_precompiles` (lower-case `a`, upper-case `B`/`C`).
 */
export const QORE_PRECOMPILES = Object.freeze({
  crossVmBridge: "0x0000000000000000000000000000000000000901",
  pqcVerify: "0x0000000000000000000000000000000000000a01",
  pqcKeyStatus: "0x0000000000000000000000000000000000000a02",
  aiRiskScore: "0x0000000000000000000000000000000000000B01",
  aiAnomalyCheck: "0x0000000000000000000000000000000000000B02",
  rlConsensusParams: "0x0000000000000000000000000000000000000C01",
});

/** The standard cosmos/evm precompiles the chain carries (activation is per network). */
export const STANDARD_PRECOMPILES = Object.freeze({
  p256: "0x0000000000000000000000000000000000000100",
  bech32: "0x0000000000000000000000000000000000000400",
  staking: "0x0000000000000000000000000000000000000800",
  distribution: "0x0000000000000000000000000000000000000801",
  ics20: "0x0000000000000000000000000000000000000802",
  bank: "0x0000000000000000000000000000000000000804",
  gov: "0x0000000000000000000000000000000000000805",
  slashing: "0x0000000000000000000000000000000000000806",
});

export const CROSSVM_SELECTORS = Object.freeze({
  executeCrossVMCall: "0x3c11078c",
  executeCrossVMCallWithCallback: "0xe152b7a0",
});

export const BRIDGE_TARGET_VM = Object.freeze({ cosmwasm: 1, svm: 2 });

/** Protocol feature that turns on executeCrossVMCallWithCallback (v3.3.0). */
export const FEATURE_CROSSVM_CALLBACK = "crossvm-evm-callback";
export const FEATURE_GAS_CAP_EIP7825 = "evm-tx-gas-cap-eip7825";
