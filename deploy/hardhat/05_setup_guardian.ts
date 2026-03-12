import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deployer } = await getNamedAccounts();

    const guardianDep = await deployments.get("Guardian");
    const vaultDep = await deployments.get("YieldPortVault");

    const signer = await hre.ethers.getSigner(deployer);

    const vault = await hre.ethers.getContractAt(
        "YieldPortVault",
        vaultDep.address,
        signer
    );

    const currentGuardian = await vault.guardian();
    if (currentGuardian === "0x0000000000000000000000000000000000000000") {
        const tx = await vault.setGuardian(guardianDep.address);
        await tx.wait();
        console.log("  → Guardian set on YieldPortVault");
    }
};
deploy.tags = ["guardian-setup"];
deploy.dependencies = ["Guardian", "setup"];
deploy.runAtTheEnd = true;
export default deploy;
