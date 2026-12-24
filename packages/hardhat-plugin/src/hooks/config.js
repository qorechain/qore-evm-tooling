import { configVariable } from "hardhat/config";
import { withPresets, validateQoreConfig, resolveQoreConfig } from "../config.js";
import { QORE_CHAIN_IDS, QORE_EXPLORER_API_URL, QORE_EXPLORER_BROWSER_URL } from "../constants.js";

export default async () => ({
  async extendUserConfig(config, next) {
    const extended = await next(config);
    const withNets = withPresets(extended, { configVariable });
    // Chain descriptors let hardhat-verify and Hardhat itself name the chains; the
    // etherscan entry is added only when an explorer API URL is configured.
    const q = extended.qorechain ?? {};
    const descriptors = { ...(withNets.chainDescriptors ?? {}) };
    for (const [label, id] of Object.entries(QORE_CHAIN_IDS)) {
      if (descriptors[id]) continue;
      const c = q.explorer?.chains?.[id] ?? {};
      // Per-network path (hardhat-verify drops a `chainid` written into apiUrl on its status poll).
      const apiUrl = c.apiUrl ?? q.explorer?.apiUrl ?? QORE_EXPLORER_API_URL[id];
      descriptors[id] = {
        name: label === "testnet" ? "QoreChain Testnet" : "QoreChain",
        blockExplorers: {
          etherscan: { name: "QoreChain Explorer", url: c.browserUrl ?? q.explorer?.browserUrl ?? QORE_EXPLORER_BROWSER_URL[id], apiUrl },
        },
      };
    }
    return { ...withNets, chainDescriptors: descriptors };
  },
  async validateUserConfig(userConfig) {
    return validateQoreConfig(userConfig);
  },
  async resolveUserConfig(userConfig, resolveConfigurationVariable, next) {
    const resolved = await next(userConfig, resolveConfigurationVariable);
    return { ...resolved, qorechain: resolveQoreConfig(userConfig.qorechain ?? {}) };
  },
});
