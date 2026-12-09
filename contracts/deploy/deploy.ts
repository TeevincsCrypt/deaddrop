import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployed = await deploy("DeadDrop", {
    from: deployer,
    log: true,
  });

  console.log(`DeadDrop contract: ${deployed.address}`);
};
export default func;
func.id = "deploy_deaddrop"; // id required to prevent reexecution
func.tags = ["DeadDrop"];
