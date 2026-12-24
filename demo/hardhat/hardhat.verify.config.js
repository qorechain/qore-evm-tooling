// Same project with the official hardhat-verify plugin, pointed at the QoreChain explorer API
// through the chain descriptor that @qorechain/hardhat-plugin adds when an API URL is set.
//   QORE_EXPLORER_API_URL_DIANA=... QORE_EXPLORER_API_KEY=... \
//     npx hardhat --config hardhat.verify.config.js verify --network qoreDiana <address> <ctor args...>
import { defineConfig, configVariable } from "hardhat/config";
import base from "./hardhat.config.js";
import hardhatVerify from "@nomicfoundation/hardhat-verify";

export default defineConfig({
  ...base,
  plugins: [...base.plugins, hardhatVerify],
  verify: { etherscan: { apiKey: configVariable("QORE_EXPLORER_API_KEY") }, blockscout: { enabled: false }, sourcify: { enabled: false } },
});
