// Canonical ABIs of the QoreChain precompiles, as the chain publishes them in
// contracts/interfaces/*.sol and contracts/abi/IQoreCrossVM.json.

const bytesIn = (name) => ({ name, type: "bytes", internalType: "bytes" });

export const IQORE_CROSSVM_ABI = [
  {
    type: "function",
    name: "executeCrossVMCall",
    stateMutability: "nonpayable",
    inputs: [
      { name: "targetVM", type: "uint8", internalType: "uint8" },
      { name: "targetContract", type: "string", internalType: "string" },
      bytesIn("payload"),
    ],
    outputs: [bytesIn("result")],
  },
  {
    type: "function",
    name: "executeCrossVMCallWithCallback",
    stateMutability: "nonpayable",
    inputs: [
      { name: "targetVM", type: "uint8", internalType: "uint8" },
      { name: "targetContract", type: "string", internalType: "string" },
      bytesIn("payload"),
    ],
    outputs: [bytesIn("result")],
  },
];

export const IQORE_PQC_ABI = [
  {
    type: "function",
    name: "pqcVerify",
    stateMutability: "view",
    inputs: [bytesIn("pubkey"), bytesIn("signature"), bytesIn("message")],
    outputs: [{ name: "valid", type: "bool", internalType: "bool" }],
  },
  {
    type: "function",
    name: "pqcKeyStatus",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address", internalType: "address" }],
    outputs: [
      { name: "registered", type: "bool", internalType: "bool" },
      { name: "algorithmId", type: "uint8", internalType: "uint8" },
      bytesIn("pubkey"),
      { name: "possessionProven", type: "bool", internalType: "bool" },
    ],
  },
];

export const IQORE_RISK_ABI = [
  {
    type: "function",
    name: "aiRiskScore",
    stateMutability: "view",
    inputs: [bytesIn("txData")],
    outputs: [
      { name: "score", type: "uint256", internalType: "uint256" },
      { name: "level", type: "uint8", internalType: "uint8" },
    ],
  },
  {
    type: "function",
    name: "aiAnomalyCheck",
    stateMutability: "view",
    inputs: [
      { name: "sender", type: "address", internalType: "address" },
      { name: "amount", type: "uint256", internalType: "uint256" },
    ],
    outputs: [
      { name: "anomalyScore", type: "uint256", internalType: "uint256" },
      { name: "flagged", type: "bool", internalType: "bool" },
    ],
  },
];

export const IQORE_CONSENSUS_ABI = [
  {
    type: "function",
    name: "rlConsensusParams",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "blockTime", type: "uint256", internalType: "uint256" },
      { name: "baseGasPrice", type: "uint256", internalType: "uint256" },
      { name: "validatorSetSize", type: "uint256", internalType: "uint256" },
      { name: "epoch", type: "uint256", internalType: "uint256" },
    ],
  },
];
