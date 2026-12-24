#!/usr/bin/env bash
# cast examples for QoreChain EVM (diana testnet, chain 9800).
# Read-only by default. Set SEND=1 (and QORE_PRIVATE_KEY, QORE_ADDRESS, COUNTER) to also send.
# The sender needs a registered PQC key and a live EVM window (scripts/qore-account.mjs).
set -euo pipefail
export ETH_RPC_URL="${ETH_RPC_URL:-https://evm-testnet.qore.host}"   # second set: https://evm-testnet-2.qore.host
QCAST="$(cd "$(dirname "$0")/../../../packages/foundry/bin" && pwd)/qcast"   # cast plus the gas-cap guard
WHO="${QORE_ADDRESS:-0xB6b0cAA0fe555547711F986bcf806322F4e00dAb}"

echo "chain id: $(cast chain-id)"

# PQC key status of an account (0x0A02): registered, algorithm id, public key, proof of possession
cast call 0x0000000000000000000000000000000000000A02 \
  'pqcKeyStatus(address)(bool,uint8,bytes,bool)' "$WHO" | awk 'NR==3{print "pubkey bytes:", (length($0)-2)/2; next}{print}'

# Consensus parameters (0x0C01): block time ms, base gas price, validator set size, epoch
cast call 0x0000000000000000000000000000000000000C01 'rlConsensusParams()(uint256,uint256,uint256,uint256)'

# An inactive precompile answers with empty data (the risk-score precompile 0x0B01 on the testnet today)
echo "0x0B01 code: $(cast code 0x0000000000000000000000000000000000000B01)  call: $(cast call 0x0000000000000000000000000000000000000B01 'aiRiskScore(address,address,uint256,bytes)(uint256,uint8)' "$WHO" "$WHO" 0 0x 2>&1 | head -1)"  # inactive: no code, empty answer

# Cross-VM call data (0x0901): executeCrossVMCall(uint8 targetVM, string target, bytes payload)
# targetVM 1 = CosmWasm, 2 = SVM. Selector 0x3c11078c; with callback 0xe152b7a0.
cast calldata 'executeCrossVMCall(uint8,string,bytes)' 1 qor1examplecontractaddress 0x7b7d
cast sig 'executeCrossVMCallWithCallback(uint8,string,bytes)'   # 0xe152b7a0

# Gas cap: 16,777,216 per transaction. qcast refuses a larger --gas-limit before signing.
"$QCAST" send 0x0000000000000000000000000000000000000001 --gas-limit 16777217 --private-key 0x01 || echo "(refused as expected, exit $?)"

if [[ "${SEND:-0}" == "1" ]]; then
  "$QCAST" send "$COUNTER" 'increment()' --private-key "$QORE_PRIVATE_KEY" --gas-price 150gwei --priority-gas-price 1gwei
  cast call "$COUNTER" 'number()(uint256)'
fi

# Verify on the explorer (Etherscan-compatible API; any non-empty key):
#   forge verify-contract <address> src/Counter.sol:Counter --verifier custom \
#     --verifier-url https://explore.qore.network/api/etherscan/testnet --verifier-api-key any \
#     --chain 9800 --constructor-args $(cast abi-encode 'constructor(uint256)' 41) --watch
#   cast source <address> -e any --explorer-api-url https://explore.qore.network/api/etherscan/testnet \
#     --explorer-url https://explore.qore.network --chain 9800
