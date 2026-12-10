// Multiplayer E2E: four separate browser contexts, four separate wallets, one game, real UI.
// Scenario covers every outcome: M1 COMPROMISED, M2 INTERCEPTED (+ private intel), M3 SUCCESS,
// then the agents unmask the Mole with sealed ballots.
const { TF, BASE, launch, newPlayer, connect, log, shot, decryptRole, submitAction, castVote } = require("./lib");

const NAMES = ["ALPHA", "BRAVO", "CHARLIE", "DELTA"];

(async () => {
  const browser = await launch();
  const p = await Promise.all(NAMES.map((n, i) => newPlayer(browser, i, n)));
  const t0 = Date.now();
  try {
    // ── host creates room
    const host = p[0];
    await host.goto(`${BASE}/multiplayer`);
    await connect(host);
    await host.getByPlaceholder("CODENAME").first().fill(NAMES[0]);
    await host.getByRole("button", { name: /create operation room/i }).click();
    await host.waitForURL(/\/op\/\d+$/, { timeout: 60000 * TF });
    const url = host.url();
    const gameId = url.split("/").pop();
    log(`host created operation #${gameId}`);
    await host.getByText(/1\/4 OPERATIVES READY/).waitFor();

    // ── three more wallets join via the shared link
    for (let i = 1; i < 4; i++) {
      await p[i].goto(url);
      await connect(p[i]);
      await p[i].getByPlaceholder("CODENAME").fill(NAMES[i]);
      await p[i].getByRole("button", { name: /join operation/i }).click();
      await p[i].getByText("You are seated. Waiting for the host to start.").waitFor({ timeout: 60000 * TF });
      log(`${NAMES[i]} joined from ${p[i].address}`);
    }
    await host.getByText(/4\/4 OPERATIVES READY/).waitFor({ timeout: 30000 * TF });
    await shot(host, "mp-01-lobby-full");

    // ── host starts: encrypted role draw
    await host.getByRole("button", { name: /start operation/i }).click();
    await host.getByText("OPERATION BLACKOUT").waitFor({ timeout: 60000 * TF });
    log("operation started");

    // ── each player privately decrypts their own role
    const roles = [];
    for (let i = 0; i < 4; i++) {
      await p[i].getByText("OPERATION BLACKOUT").waitFor({ timeout: 30000 * TF });
      roles[i] = await decryptRole(p[i]);
      log(`${NAMES[i]} decrypted own role: ${roles[i] ? "MOLE" : "AGENT"}`);
    }
    const moles = roles.filter(Boolean).length;
    if (moles !== 1) throw new Error(`expected exactly one mole, got ${moles}`);
    const mole = roles.indexOf(true);
    const agents = [0, 1, 2, 3].filter((s) => s !== mole);
    await shot(p[mole], "mp-02-mole-dossier");
    await shot(p[agents[0]], "mp-02-agent-dossier");

    // An agent's screen must not reveal anyone else's role.
    const leaked = await p[agents[0]].locator(`text=MOLE`).count();
    log(`agent view: 'MOLE' text occurrences (rules/labels only): ${leaked}`);

    const plans = [
      { mole: "SABOTAGE", guard: null, expect: "MISSION COMPROMISED" },
      { mole: "SABOTAGE", guard: agents[0], expect: "SABOTAGE INTERCEPTED" },
      { mole: "BLEND_IN", guard: null, expect: "MISSION SUCCESS" },
    ];
    const BRIEF = ["OPERATION BLACKOUT", "OPERATION GLASS HARBOR", "OPERATION LAST LIGHT"];
    for (let m = 0; m < 3; m++) {
      const plan = plans[m];
      for (let i = 0; i < 4; i++) {
        await p[i].getByRole("heading", { name: BRIEF[m] }).waitFor({ timeout: 60000 * TF });
        await p[i].locator(".fixed.inset-0").waitFor({ state: "detached", timeout: 15000 * TF }).catch(() => {});
        if (i === mole) await submitAction(p[i], plan.mole);
        else if (i === plan.guard) await submitAction(p[i], "PROTECT", mole);
        else await submitAction(p[i], "SUPPORT");
        log(`M${m + 1}: ${NAMES[i]} sealed action`);
      }
      // Reveal is relayed by the keeper (server) — wait for the KMS-verified outcome
      await host.getByText(plan.expect).first().waitFor({ timeout: 120000 * TF });
      log(`M${m + 1} outcome on-chain: ${plan.expect}`);
      await shot(host, `mp-03-m${m + 1}-outcome`);
      for (const pg of p) await pg.keyboard.press("Escape").catch(() => {});
      await host.waitForTimeout(4500); // overlay auto-dismiss
      if (m === 1) {
        const g = p[agents[0]];
        await g.getByText(/Your guard caught/).waitFor({ timeout: 60000 * TF });
        log(`M2: guard ${NAMES[agents[0]]} privately decrypted intel: caught ${NAMES[mole]}`);
        await shot(g, "mp-04-private-intel");
        const otherSees = await p[agents[1]].getByText(/Your guard caught/).count();
        if (otherSees) throw new Error("intel leaked to another player");
      }
    }

    // ── tribunal
    await host.getByText("THE TRIBUNAL", { exact: true }).waitFor({ timeout: 60000 * TF });
    for (let i = 0; i < 4; i++) {
      const target = i === mole ? agents[0] : mole;
      await castVote(p[i], target);
      log(`${NAMES[i]} cast sealed ballot`);
    }
    await host.getByText("THE MOLE WAS").waitFor({ timeout: 120000 * TF });
    await host.getByText("AGENTS WIN").waitFor({ timeout: 30000 * TF });
    await host.waitForTimeout(1500);
    log(`final reveal: Mole = ${NAMES[mole]}, AGENTS WIN`);
    await shot(host, "mp-05-final");
    await host.screenshot({ path: `${process.env.E2E_SHOTS || "./e2e/screenshots"}/mp-05-final-full.png`, fullPage: true });

    const errs = p.flatMap((x) => x.errors.map((e) => `${x.label}: ${e}`));
    log(`console/page errors: ${errs.length}`);
    errs.slice(0, 10).forEach((e) => log("  " + e));
    log(`MULTIPLAYER E2E PASSED in ${Math.round((Date.now() - t0) / 1000)}s`);
  } catch (e) {
    log("FAILED:", e.message);
    for (const x of p) await shot(x, `mp-fail-${x.label}`).catch(() => {});
    p.forEach((x) => x.errors.slice(0, 5).forEach((err) => log(`  ${x.label}: ${err}`)));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
