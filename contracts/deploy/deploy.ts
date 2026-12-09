import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  // hardhat-deploy (ethers v5) defaults to a 1.5 gwei tip, which can demand far more ETH up
  // front than the network needs. On live networks, use the node's own fee suggestion.
  let fees: { maxFeePerGas?: string; maxPriorityFeePerGas?: string } = {};
  if (hre.network.live) {
    const block = await hre.network.provider.send("eth_getBlockByNumber", ["latest", false]);
    const tip = BigInt(await hre.network.provider.send("eth_maxPriorityFeePerGas", []));
    const base = BigInt(block.baseFeePerGas);
    fees = { maxPriorityFeePerGas: tip.toString(), maxFeePerGas: (base * 2n + tip).toString() };
  }

  const deployed = await deploy("DeadDrop", {
    from: deployer,
    log: true,
    ...fees,
  });

  console.log(`DeadDrop contract: ${deployed.address}`);
};
export default func;
func.id = "deploy_deaddrop"; // id required to prevent reexecution
func.tags = ["DeadDrop"];
