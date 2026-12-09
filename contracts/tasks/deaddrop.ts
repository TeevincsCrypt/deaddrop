import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

const PHASES = ["Lobby", "Mission", "MissionReveal", "Voting", "VoteReveal", "Finished", "Cancelled"];
const OUTCOMES: Record<number, string> = { 0: "SUCCESS", 1: "COMPROMISED", 2: "INTERCEPTED", 255: "—" };

/**
 * Example:
 *   npx hardhat --network sepolia deaddrop:address
 */
task("deaddrop:address", "Prints the DeadDrop address").setAction(async (_args: TaskArguments, hre) => {
  const d = await hre.deployments.get("DeadDrop");
  console.log(`DeadDrop address: ${d.address}`);
});

/**
 * Example:
 *   npx hardhat --network sepolia deaddrop:status --game 1
 */
task("deaddrop:status", "Prints the public state of a game")
  .addParam("game", "Game id")
  .setAction(async (args: TaskArguments, hre) => {
    const d = await hre.deployments.get("DeadDrop");
    const c = await hre.ethers.getContractAt("DeadDrop", d.address);
    const id = BigInt(args.game);
    const g = await c.getGame(id);
    const [players, names] = await c.getPlayers(id);
    const outcomes = await c.getOutcomes(id);
    console.log(`Game #${id} @ ${d.address}`);
    console.log(`  phase:     ${PHASES[Number(g.phase)]}`);
    console.log(`  mission:   ${Number(g.currentMission) + 1}/3   submittedMask=0b${Number(g.submittedMask).toString(2)}`);
    console.log(`  outcomes:  ${outcomes.map((o) => OUTCOMES[Number(o)]).join(" | ")}`);
    players.forEach((p, i) => console.log(`  seat ${i}:    ${names[i] || "(empty)"}  ${p}`));
    if (Number(g.phase) === 5) {
      console.log(`  mole seat: ${g.moleSeat}  votes on mole: ${g.moleVotes}  agents win: ${g.agentsWin}`);
    }
  });
