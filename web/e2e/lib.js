// Shared helpers for the local end-to-end tests (hardhat node + FHEVM mock + real Next.js server).
// Each player is a separate browser context with its own injected EIP-1193 wallet that forwards
// to the local node (whose dev accounts are unlocked, so eth_sendTransaction / eth_signTypedData_v4 work).
const { chromium } = require("playwright");

const BASE = process.env.E2E_BASE || "http://localhost:3100";
const RPC = process.env.E2E_RPC || "http://127.0.0.1:8545";
const SHOTS = process.env.E2E_SHOTS || "./e2e/screenshots";

// Hardhat default mnemonic accounts #0-#3 (public test keys; local only)
const ACCOUNTS = [
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
];

function walletShim(address, rpc) {
  return `
  (() => {
    const ADDR = ${JSON.stringify(address)};
    const RPC = ${JSON.stringify(rpc)};
    let id = 0;
    const listeners = {};
    async function forward(method, params) {
      const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: params || [] }) });
      const j = await r.json();
      if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
      return j.result;
    }
    const provider = {
      isE2EWallet: true,
      async request({ method, params }) {
        switch (method) {
          case "eth_requestAccounts": case "eth_accounts": return [ADDR];
          case "eth_chainId": return "0x7a69";
          case "net_version": return "31337";
          case "wallet_switchEthereumChain": case "wallet_addEthereumChain": return null;
          case "wallet_requestPermissions": case "wallet_getPermissions": return [{ parentCapability: "eth_accounts" }];
          default: return forward(method, params);
        }
      },
      on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
      removeListener(evt, fn) { listeners[evt] = (listeners[evt] || []).filter((f) => f !== fn); },
    };
    window.ethereum = provider;
  })();`;
}

async function launch() {
  return chromium.launch();
}

async function newPlayer(browser, index, label) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(walletShim(ACCOUNTS[index], RPC));
  const page = await ctx.newPage();
  page.label = label;
  page.address = ACCOUNTS[index];
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && page.errors.push(m.text().slice(0, 300)));
  return page;
}

async function connect(page) {
  const btn = page.getByRole("button", { name: /connect wallet/i }).first();
  if (!(await btn.isVisible().catch(() => false))) return;
  await btn.click();
  await page.getByText(/browser wallet|injected/i).first().click();
  await page.getByRole("button", { name: /connect wallet/i }).first().waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
}

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function shot(page, name) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function decryptRole(page) {
  const btn = page.getByRole("button", { name: /decrypt my role/i });
  await btn.waitFor({ timeout: 60000 });
  await btn.click();
  const mole = page.getByText("THE MOLE", { exact: true });
  const agent = page.getByText("AGENT", { exact: true }).first();
  await Promise.race([mole.waitFor({ timeout: 60000 }), page.locator("text=Hold the missions and unmask the Mole").waitFor({ timeout: 60000 })]);
  const isMole = await mole.isVisible().catch(() => false);
  void agent;
  return isMole;
}

async function submitAction(page, kind, targetSeat) {
  await page.getByRole("button", { name: new RegExp(`^${kind.replace("_", " ")}`, "i") }).first().click();
  if (kind === "PROTECT") await page.getByTestId(`guard-${targetSeat}`).click();
  const mission = await page.locator("h2").first().innerText();
  await page.getByRole("button", { name: /encrypt & submit action/i }).click();
  // Sealed — or, if ours was the last action, the game already advanced past this mission.
  await page.waitForFunction(
    (m) => document.body.innerText.includes("ACTION SEALED ON-CHAIN") || !document.body.innerText.includes(m),
    mission,
    { timeout: 90000 },
  );
}

async function castVote(page, targetSeat) {
  await page.getByTestId(`vote-${targetSeat}`).click();
  await page.getByRole("button", { name: /encrypt & cast ballot/i }).click();
  await page.waitForFunction(
    () => /BALLOT SEALED|DECRYPTING THE VERDICT|THE MOLE WAS|DECLASSIFIED/.test(document.body.innerText),
    null,
    { timeout: 90000 },
  );
}

async function rpc(method, params = []) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return (await r.json()).result;
}

/** Advance local block time (Ghost "deliberation" delays are measured against block timestamps). */
async function warp(seconds) {
  await rpc("evm_increaseTime", [seconds]);
  await rpc("evm_mine", []);
}

module.exports = { BASE, ACCOUNTS, launch, newPlayer, connect, log, shot, decryptRole, submitAction, castVote, warp, rpc };
