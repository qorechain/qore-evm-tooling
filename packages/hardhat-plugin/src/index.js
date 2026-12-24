// @qorechain/hardhat-plugin - QoreChain EVM support for Hardhat 3.
//
//   import qorechain from "@qorechain/hardhat-plugin";
//   export default defineConfig({ plugins: [qorechain], solidity: "0.8.28" });
//
// Adds: network presets (qoreDiana, qoreMainnet, qoreLocal), the gas-cap guard,
// `connection.qore` precompile helpers, and the `qore status|window|verify` tasks.

import { emptyTask, task } from "hardhat/config";

const plugin = {
  id: "qorechain",
  npmPackage: "@qorechain/hardhat-plugin",
  hookHandlers: {
    config: () => import("./hooks/config.js"),
    network: () => import("./hooks/network.js"),
  },
  tasks: [
    emptyTask("qore", "QoreChain tasks").build(),
    task(["qore", "status"], "Show the network's active precompiles, gas cap and feature switches")
      .setAction(() => import("./tasks/status.js"))
      .build(),
    task(["qore", "window"], "Show an account's EVM authorisation window (read-only)")
      .addOption({ name: "address", description: "0x or qor1 address (default: first configured account)", defaultValue: "" })
      .setAction(() => import("./tasks/window.js"))
      .build(),
    task(["qore", "verify"], "Verify a deployed contract on the QoreChain explorer (Etherscan-compatible API)")
      .addOption({ name: "address", description: "Contract address", defaultValue: "" })
      .addOption({ name: "contract", description: "Contract name or fully qualified name (contracts/X.sol:X)", defaultValue: "" })
      .addOption({ name: "constructorArgs", description: "Constructor arguments as a JSON array", defaultValue: "" })
      .addOption({ name: "constructorArgsHex", description: "ABI-encoded constructor arguments (hex)", defaultValue: "" })
      .addOption({ name: "deployTx", description: "Creation transaction hash: constructor arguments are read from it and the explorer checks them (creationTxHash)", defaultValue: "" })
      .addOption({ name: "apiUrl", description: "Explorer API URL (overrides config and QORE_EXPLORER_API_URL)", defaultValue: "" })
      .addOption({ name: "apiKey", description: "Explorer API key (default: QORE_EXPLORER_API_KEY)", defaultValue: "" })
      .addOption({ name: "browserUrl", description: "Explorer front-end URL, for the printed link", defaultValue: "" })
      .addFlag({ name: "noWait", description: "Submit and return without polling the status" })
      .setAction(() => import("./tasks/verify.js"))
      .build(),
  ],
};

export default plugin;

export * from "./constants.js";
export * from "./abi.js";
export { QoreGasCapError, QoreEstimateLimitError, estimateAllowance, assertGasWithinCap, checkRequest, resolveCap, gasOfRawTransaction } from "./gas-guard.js";
export { qorechainNetworks, withPresets, validateQoreConfig, resolveQoreConfig } from "./config.js";
export {
  pqcKeyStatus,
  pqcVerify,
  rlConsensusParams,
  aiRiskScore,
  aiAnomalyCheck,
  crossVmCallData,
  crossVmCallWithCallbackData,
  crossVmCallRequest,
  decodeCrossVmResult,
  qoreStatus,
  assertPrecompileActive,
  PrecompileInactiveError,
} from "./precompiles.js";
export { EtherscanClient, EtherscanApiError, constructorArgsFromCreationInput, normalizeCompilerVersion } from "./etherscan.js";
export { encodeConstructorArgs, verificationInputFromArtifacts, resolveConstructorArgs, submitVerification } from "./verify.js";
