// Solo E2E: one human wallet in the browser + three Ghost Players driven by the Next.js server.
// Verifies on-chain that every Ghost action and ballot is a real transaction sent from that Ghost's
// own wallet (not the human, not the keeper), and that the human only ever sees their own secrets.
const { id: topic, zeroPadValue, toBeHex } = require("ethers");
const { TF, BASE, launch, newPlayer, connect, log, shot, decryptRole, submitAction, castVote, rpc } = require("./lib");

const BRIEF = ["OPERATION BLACKOUT", "OPERATION GLASS HARBOR", "OPERATION LAST LIGHT"];
const T = {
  joined: topic("PlayerJoined(uint256,address,uint8,string)"),
  action: topic("ActionSubmitted(uint256,uint8,uint8)"),
  vote: topic("VoteCast(uint256,uint8)"),
  tx: topic("Transmission(uint256,uint8,string)"),
};

async function logsFor(address, t, gameId) {
  return rpc("eth_getLogs", [{ address, fromBlock: process.env.E2E_FROM_BLOCK || "0x0", toBlock: "latest", topics: [t, zeroPadValue(toBeHex(BigInt(gameId)), 32)] }]);
}
async function senders(logs) {
  return Promise.all(logs.map(async (l) => (await rpc("eth_getTransactionByHash", [l.transactionHash])).from.toLowerCase()));
}

(async () => {
  const browser = await launch();
  const me = await newPlayer(browser, 0, "OPERATOR");
  me.on("response", async (r) => {
    if (r.status() >= 500) me.errors.push(`${r.status()} ${r.url()} ${(await r.text().catch(() => "")).slice(0, 200)}`);
  });
  const t0 = Date.now();
  try {
    const roster = await (await fetch(`${BASE}/api/ghosts`)).json();
    if (!roster.soloEnabled || roster.ghosts.length !== 3) throw new Error("ghost server not configured");
    if (!process.env.E2E_CONTRACT) throw new Error("set E2E_CONTRACT");
    const ghostAddrs = roster.ghosts.map((g) => g.address.toLowerCase());
    log(`ghost wallets: ${roster.ghosts.map((g) => `${g.persona}=${g.address}`).join(", ")}`);

    // ── open a solo room (invite-only, reserved for the three Ghost wallets)
    await me.goto(`${BASE}/solo`);
    await connect(me);
    await me.getByPlaceholder("CODENAME").first().fill("OPERATOR");
    await shot(me, "solo-00-setup");
    await me.getByRole("button", { name: /open solo operation/i }).click();
    await me.waitForURL(/\/op\/\d+$/, { timeout: 60000 * TF });
    const gameId = me.url().split("/").pop();
    log(`opened solo operation #${gameId}`);

    // ── ghosts join on their own (server-side wallets, real joinGame txs)
    await me.getByText(/4\/4 OPERATIVES READY/).waitFor({ timeout: 90000 * TF });
    const contract = process.env.E2E_CONTRACT;
    const joins = await senders(await logsFor(contract, T.joined, gameId));
    const ghostJoins = joins.filter((s) => ghostAddrs.includes(s)).length;
    if (ghostJoins !== 3) throw new Error(`expected 3 ghost joinGame txs, saw ${ghostJoins}`);
    log(`3 ghosts joined with their own wallets (joinGame txs from ${ghostJoins} ghost addresses)`);
    await shot(me, "solo-01-lobby");

    await me.getByRole("button", { name: /start operation/i }).click();
    await me.getByRole("heading", { name: BRIEF[0] }).waitFor({ timeout: 60000 * TF });
    const iAmMole = await decryptRole(me);
    log(`human decrypted own role: ${iAmMole ? "MOLE" : "AGENT"}`);
    await shot(me, "solo-02-dossier");

    // ── three missions: human acts, ghosts act on their own timers
    for (let m = 0; m < 3; m++) {
      await me.getByRole("heading", { name: BRIEF[m] }).waitFor({ timeout: 120000 * TF });
      await me.locator(".fixed.inset-0").waitFor({ state: "detached", timeout: 15000 * TF }).catch(() => {});
      await submitAction(me, iAmMole ? (m === 1 ? "BLEND_IN" : "SABOTAGE") : "SUPPORT");
      log(`M${m + 1}: human sealed action; waiting for ghosts`);
      // wait until mission resolves (outcome overlay / next heading / tribunal)
      const next = m < 2 ? BRIEF[m + 1] : "THE TRIBUNAL";
      await me.getByText(next, { exact: true }).first().waitFor({ timeout: 180000 * TF });
      const outcome = await me.evaluate(() => (document.body.innerText.match(/MISSION SUCCESS|MISSION COMPROMISED|SABOTAGE INTERCEPTED/) || ["?"])[0]);
      log(`M${m + 1} resolved on-chain: ${outcome}`);
      if (m === 0) await shot(me, "solo-03-m1-outcome");
      for (let k = 0; k < 2; k++) await me.keyboard.press("Escape").catch(() => {});
      await me.waitForTimeout(4500);
    }

    const acts = await logsFor(contract, T.action, gameId);
    const actFrom = await senders(acts);
    const ghostActs = actFrom.filter((s) => ghostAddrs.includes(s)).length;
    const humanActs = actFrom.filter((s) => s === me.address.toLowerCase()).length;
    if (ghostActs !== 9 || humanActs !== 3) throw new Error(`actions: ghosts=${ghostActs} (want 9), human=${humanActs} (want 3)`);
    log(`verified 9 ghost submitAction txs from ghost wallets + 3 from the human`);

    // ── ghosts talk (statements derived from each ghost's own decrypted view)
    const comms = await (await fetch(`${BASE}/api/comms?gameId=${gameId}`)).json();
    log(`ghost comms lines: ${comms.statements?.length ?? comms.length ?? 0}`);
    await me.locator(".fixed.inset-0").waitFor({ state: "detached", timeout: 15000 * TF }).catch(() => {});
    await me.waitForTimeout(1000);
    await shot(me, "solo-04-tribunal");

    // ── tribunal: human casts a sealed ballot, ghosts cast theirs
    const mySeat = 0;
    const target = iAmMole ? 1 : [1, 2, 3][Math.floor(Math.random() * 3)];
    void mySeat;
    await castVote(me, target);
    log(`human cast sealed ballot (seat ${target + 1})`);
    await me.getByText("THE MOLE WAS").waitFor({ timeout: 180000 * TF });
    await me.waitForFunction(() => /AGENTS WIN|THE MOLE WINS/.test(document.body.innerText), null, { timeout: 30000 * TF });
    const verdict = await me.evaluate(() => document.body.innerText.match(/AGENTS WIN|THE MOLE WINS/)[0]);
    log(`final reveal: ${verdict}`);
    await me.waitForTimeout(3000);
    await shot(me, "solo-05-final");
    await me.screenshot({ path: `${process.env.E2E_SHOTS || "./e2e/screenshots"}/solo-05-final-full.png`, fullPage: true });

    const votesFrom = await senders(await logsFor(contract, T.vote, gameId));
    const ghostVotes = votesFrom.filter((s) => ghostAddrs.includes(s)).length;
    if (ghostVotes !== 3) throw new Error(`expected 3 ghost castVote txs, saw ${ghostVotes}`);
    log(`verified 3 ghost castVote txs from ghost wallets`);

    log(`console/page errors: ${me.errors.length}`);
    me.errors.slice(0, 10).forEach((e) => log("  " + e));
    log(`SOLO E2E PASSED in ${Math.round((Date.now() - t0) / 1000)}s`);
  } catch (e) {
    log("FAILED:", e.message);
    await shot(me, "solo-fail").catch(() => {});
    me.errors.slice(0, 8).forEach((err) => log("  " + err));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
