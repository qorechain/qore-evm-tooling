// A minimal client for the standard Etherscan contract-verification API:
//   POST module=contract&action=verifysourcecode   -> { status: "1", result: <guid> }
//   GET  module=contract&action=checkverifystatus  -> { status, result: "Pending in queue" | "Pass - Verified" | "Fail - ..." }
//   GET  module=contract&action=getsourcecode      -> { status: "1", result: [{ SourceCode, ABI, ContractName, ... }] }
// The base URL is configurable; the QoreChain explorer API is designed to this shape.

export class EtherscanApiError extends Error {
  constructor(message, { status, body, url } = {}) {
    super(message);
    this.name = "EtherscanApiError";
    this.httpStatus = status;
    this.body = body;
    this.url = url;
  }
}

/** The explorer's answer when a contract is already verified, in the wordings Etherscan-compatible APIs use. */
export function isAlreadyVerified(text) {
  return /already verified/i.test(String(text ?? ""));
}

export class EtherscanClient {
  /**
   * @param {object} opts
   * @param {string} opts.apiUrl     base API URL, e.g. https://explorer.example/api
   * @param {string} [opts.apiKey]   sent as `apikey`; omitted when empty
   * @param {number} [opts.chainId]  sent as `chainid` (Etherscan API v2 style); harmless for a v1-style API
   * @param {typeof fetch} [opts.fetch]
   */
  constructor({ apiUrl, apiKey, chainId, fetch: fetchImpl = globalThis.fetch }) {
    if (!apiUrl) throw new Error("explorer apiUrl is required");
    this.apiUrl = apiUrl;
    this.apiKey = apiKey || undefined;
    this.chainId = chainId;
    this.fetch = fetchImpl;
  }

  #url(query) {
    const u = new URL(this.apiUrl);
    // `chainid` picks the network on an Etherscan v2 style `/api`; a per-network path
    // (`/api/etherscan/testnet`) already names it, and a mismatch there is refused.
    const perNetwork = /\/api\/etherscan\/[^/]+\/?$/.test(u.pathname);
    if (this.chainId !== undefined && !perNetwork && !u.searchParams.has("chainid")) u.searchParams.set("chainid", String(this.chainId));
    for (const [k, v] of Object.entries(query)) if (v !== undefined) u.searchParams.set(k, String(v));
    return u;
  }

  async #parse(res, url) {
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new EtherscanApiError(`explorer answered HTTP ${res.status} with non-JSON body`, { status: res.status, body: text.slice(0, 500), url: String(url) });
    }
    if (!res.ok) throw new EtherscanApiError(`explorer answered HTTP ${res.status}: ${body?.result ?? body?.message ?? ""}`, { status: res.status, body, url: String(url) });
    return body;
  }

  /**
   * Submit standard-JSON-input verification. Returns the GUID to poll.
   * @param {object} p
   * @param {string} p.address           0x contract address
   * @param {object|string} p.standardJsonInput  solc standard JSON input (object or string)
   * @param {string} p.contractName      fully qualified "path/File.sol:Name" as in the input's sources
   * @param {string} p.compilerVersion   "v0.8.24+commit.e11b9ed9"
   * @param {string} [p.constructorArgs] ABI-encoded constructor arguments, hex, with or without 0x
   * @param {string} [p.licenseType]     Etherscan license number, optional
   * @param {string} [p.creationTxHash]  QoreChain extension: the creation tx, so the explorer checks
   *                                     the creation code and constructor arguments against it
   * @param {string} [p.codeFormat]      default solidity-standard-json-input; vyper-json for Vyper
   */
  async verifySourceCode({ address, standardJsonInput, contractName, compilerVersion, constructorArgs = "", licenseType, creationTxHash, codeFormat = "solidity-standard-json-input" }, retry = {}) {
    const url = this.#url({ module: "contract", action: "verifysourcecode" });
    const form = new URLSearchParams();
    if (this.apiKey) form.set("apikey", this.apiKey);
    form.set("module", "contract");
    form.set("action", "verifysourcecode");
    form.set("contractaddress", address);
    form.set("sourceCode", typeof standardJsonInput === "string" ? standardJsonInput : JSON.stringify(standardJsonInput));
    form.set("codeformat", codeFormat);
    form.set("contractname", contractName);
    form.set("compilerversion", normalizeCompilerVersion(compilerVersion));
    // Etherscan's historical misspelling; both spellings are sent so either server reads it.
    const args = String(constructorArgs ?? "").replace(/^0x/i, "");
    form.set("constructorArguements", args);
    form.set("constructorArguments", args);
    if (licenseType !== undefined) form.set("licenseType", String(licenseType));
    if (creationTxHash) form.set("creationTxHash", creationTxHash);
    // The explorer rate-limits submissions only (per IP; polls and reads are never limited).
    // A 429 answer means the submission was NOT accepted, so it is safe to send it again after
    // a wait. Polls are not retried here: a 429 on a poll is an error.
    const { retries = 3, baseDelayMs = 30_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onRetry } = retry;
    let res;
    for (let attempt = 0; ; attempt++) {
      res = await this.fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form.toString() });
      if (res.status !== 429 || attempt >= retries) break;
      const wait = Math.min(10 * 60_000, baseDelayMs * 2 ** attempt);
      onRetry?.({ attempt: attempt + 1, waitMs: wait });
      await res.text().catch(() => {});
      await sleep(wait);
    }
    if (res.status === 429) {
      const text = await res.text().catch(() => "");
      throw new EtherscanApiError(`explorer rate limit on verifysourcecode, try again later: ${text.slice(0, 200)}`, { status: 429, body: text, url: String(url) });
    }
    const body = await this.#parse(res, url);
    if (String(body.status) !== "1") {
      if (isAlreadyVerified(body.result) || isAlreadyVerified(body.message)) return { alreadyVerified: true, body };
      throw new EtherscanApiError(`verifysourcecode refused: ${body.result ?? body.message}`, { status: res.status, body, url: String(url) });
    }
    return { guid: String(body.result), body };
  }

  /** One status poll. Returns { state: "pending" | "pass" | "fail" | "already", message }. */
  async checkVerifyStatus(guid) {
    const url = this.#url({ module: "contract", action: "checkverifystatus", guid, apikey: this.apiKey });
    const res = await this.fetch(url, { method: "GET" });
    const body = await this.#parse(res, url);
    const msg = String(body.result ?? body.message ?? "");
    if (isAlreadyVerified(msg)) return { state: "already", message: msg, body };
    if (/^pending|in queue/i.test(msg)) return { state: "pending", message: msg, body };
    if (/rate limit/i.test(msg)) throw new EtherscanApiError(`explorer rate limit: ${msg}`, { body });
    if (String(body.status) === "1" && /^pass/i.test(msg)) return { state: "pass", message: msg, body };
    return { state: "fail", message: msg, body };
  }

  /** Poll until verification leaves the queue. */
  async waitForVerification(guid, { intervalMs = 2000, timeoutMs = 120000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const s = await this.checkVerifyStatus(guid);
      if (s.state !== "pending") return s;
      if (Date.now() > deadline) throw new EtherscanApiError(`verification ${guid} still pending after ${timeoutMs} ms`);
      await sleep(intervalMs);
    }
  }

  /** getsourcecode; `verified` is true when SourceCode is non-empty. */
  async getSourceCode(address) {
    const url = this.#url({ module: "contract", action: "getsourcecode", address, apikey: this.apiKey });
    const res = await this.fetch(url, { method: "GET" });
    const body = await this.#parse(res, url);
    const entry = Array.isArray(body.result) ? body.result[0] : undefined;
    return { verified: Boolean(entry?.SourceCode), entry, body };
  }
}

/** Etherscan expects "v<version>+commit.<hash>", e.g. v0.8.24+commit.e11b9ed9; Vyper "vyper:0.4.3". */
export function normalizeCompilerVersion(v) {
  const s = String(v ?? "").trim();
  if (!s) throw new Error("compiler version is required");
  if (/^vyper:/i.test(s)) return s.toLowerCase();
  return s.startsWith("v") ? s : `v${s}`;
}

/**
 * Constructor arguments from the creation transaction: its input is the creation
 * bytecode followed by the ABI-encoded arguments.
 */
export function constructorArgsFromCreationInput(creationInput, artifactBytecode) {
  const input = String(creationInput).replace(/^0x/i, "").toLowerCase();
  const code = String(artifactBytecode).replace(/^0x/i, "").toLowerCase();
  if (!code) throw new Error("artifact has no bytecode");
  if (!input.startsWith(code)) {
    throw new Error("the creation transaction does not start with the artifact's bytecode (different build, libraries or metadata)");
  }
  return input.slice(code.length);
}
