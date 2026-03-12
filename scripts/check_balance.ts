import { ethers, getNamedAccounts } from "hardhat";

async function main() {
    const { deployer } = await getNamedAccounts();
    const signers = await ethers.getSigners();
    const signer = signers[0];

    console.log("--- Unichain Connection Check ---");
    console.log(`Named 'deployer': ${deployer}`);
    console.log(`Signer [0]:       ${signer.address}`);

    const balance = await ethers.provider.getBalance(signer.address);
    console.log(`Balance:          ${ethers.formatEther(balance)} ETH`);

    const network = await ethers.provider.getNetwork();
    console.log(`Network Chain ID: ${network.chainId}`);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
