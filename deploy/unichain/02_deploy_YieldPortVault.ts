import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

// Real addresses on Unichain Sepolia
const USDC_UNICHAIN_SEPOLIA = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const SPOKE_POOL_UNICHAIN_SEPOLIA = "0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64";

// USDC on Base Sepolia (Circle)
const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    console.log("\n🚀 Deploying YieldPortVault to Unichain Sepolia...");

    await deploy("YieldPortVault", {
        from: deployer,
        args: [
            USDC_UNICHAIN_SEPOLIA,
            SPOKE_POOL_UNICHAIN_SEPOLIA,
            USDC_BASE_SEPOLIA,
        ],
        log: true,
        waitConfirmations: 2,
    });

    console.log("✅ YieldPortVault (ypUSDC) deployed!");
};
deploy.tags = ["YieldPortVault"];
deploy.dependencies = ["UnichainYieldVault"];
export default deploy;
