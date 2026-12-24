import { defineConfig } from "hardhat/config";
import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import qorechain from "@qorechain/hardhat-plugin";

// The plugin adds the networks qoreDiana (9800), qoreMainnet (9801) and qoreLocal
// (127.0.0.1:8545); their account is the QORE_PRIVATE_KEY config variable.
export default defineConfig({
  plugins: [hardhatEthers, qorechain],
  solidity: { version: "0.8.28", settings: { optimizer: { enabled: true, runs: 200 } } },
  networks: {
    // A local simulation with QoreChain's testnet chain id, so the guard applies to it too.
    qoreSim: { type: "edr-simulated", chainId: 9800 },
    // Used by the tests: an HTTP connection (Hardhat signs locally) to a local simulated node.
    // The key is a fixed dummy test key the simulated node does not hold, so Hardhat must sign.
    qoreSimHttp: {
      type: "http",
      chainId: 9800,
      url: "http://127.0.0.1:8546",
      accounts: ["0x1111111111111111111111111111111111111111111111111111111111111111"],
    },
  },
  qorechain: {
    // gasCap: 16_777_216,   // default; false turns the guard off
    explorer: {
      // The QoreChain explorer verification API is not live yet: point this (or
      // QORE_EXPLORER_API_URL) at it when it is. Tests use a local mock.
      chains: { 9800: { apiUrl: process.env.QORE_EXPLORER_API_URL_DIANA } },
    },
  },
});
