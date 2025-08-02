require("dotenv").config();
const ethers = require("ethers");
const { FlashbotsBundleProvider } = require("@flashbots/ethers-provider-bundle");
const winston = require('winston');

// --- Configuration ---
const {
    COMPROMISED_PRIVATE_KEY,
    SAFE_WALLET,
    INFURA_KEY,
    ETH_THRESHOLD = "0.004",
    TARGET_TOKEN = "USDT",
    ETH_SWEEP_THRESHOLD = "0.1"
} = process.env;

// --- IMPROVEMENT: Setup proper logging ---
const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
    transports: [
        new winston.transports.File({ filename: 'eth_rescue.log' }),
        new winston.transports.Console({ format: winston.format.simple() }),
    ],
});

const provider = new ethers.InfuraProvider("mainnet", INFURA_KEY);
const signer = new ethers.Wallet(COMPROMISED_PRIVATE_KEY, provider);

const TOKENS = {
    USDT: { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 },
};

// --- IMPROVEMENT: Function to confirm transaction on-chain ---
async function confirmTransaction(txHash, bundleType) {
    logger.info(`[CONFIRM] Waiting for ${bundleType} transaction to be mined... Hash: ${txHash}`);
    try {
        const receipt = await provider.waitForTransaction(txHash, 1, 120000); // Wait for 1 confirmation, timeout 2 mins
        if (receipt && receipt.status === 1) {
            logger.info(`[✅] ${bundleType} rescue successful! Transaction confirmed on-chain.`);
        } else {
            logger.error(`[❌] ${bundleType} transaction failed or was reverted on-chain.`);
        }
    } catch (e) {
        logger.error(`[❌] Error confirming transaction: ${e.message}`);
    }
}

async function runRescue() {
    logger.info("--- Starting ETH Rescue Check ---");
    const flashbotsProvider = await FlashbotsBundleProvider.create(provider, signer);
    const ethBalance = await provider.getBalance(signer.address);

    // --- IMPROVEMENT: Native ETH Sweep Logic ---
    const sweepThreshold = ethers.parseEther(ETH_SWEEP_THRESHOLD);
    if (ethBalance > sweepThreshold) {
        logger.info(`[ACTION] High ETH balance detected (${ethers.formatEther(ethBalance)} ETH). Attempting to sweep.`);
        const feeData = await provider.getFeeData();
        const gasLimit = 21000n; // Standard for ETH transfer
        const gasCost = gasLimit * (feeData.maxFeePerGas || feeData.gasPrice);
        
        if (ethBalance > gasCost) {
            const amountToSend = ethBalance - gasCost;
            logger.info(`[ACTION] Sweeping ${ethers.formatEther(amountToSend)} ETH to safe wallet.`);
            const tx = {
                to: SAFE_WALLET,
                value: amountToSend,
                gasLimit: gasLimit,
                maxFeePerGas: feeData.maxFeePerGas,
                maxPriorityFeePerGas: feeData.maxPriorityFeePerGas,
                nonce: await provider.getTransactionCount(signer.address),
                chainId: 1,
                type: 2,
            };
            const signedTx = await signer.signTransaction(tx);
            try {
                const res = await provider.broadcastTransaction(signedTx);
                logger.info(`[ACTION] ETH sweep transaction sent. Hash: ${res.hash}`);
                await confirmTransaction(res.hash, "ETH SWEEP");
                return; // Exit after sweeping ETH
            } catch (e) {
                 logger.error(`[❌] ETH sweep failed: ${e.message}`);
            }
        }
    }

    // --- Token Rescue Logic ---
    const tokenInfo = TOKENS[TARGET_TOKEN];
    if (!tokenInfo) {
        logger.error(`Token ${TARGET_TOKEN} not configured.`);
        return;
    }
    const erc20 = new ethers.Contract(tokenInfo.address, ["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"], signer);
    const tokenBalance = await erc20.balanceOf(signer.address);

    logger.info(`Balance: ${ethers.formatEther(ethBalance)} ETH | ${TARGET_TOKEN}: ${ethers.formatUnits(tokenBalance, tokenInfo.decimals)}`);

    if (tokenBalance === 0n) {
        logger.info(`[WAIT] No ${TARGET_TOKEN} to rescue.`);
        return;
    }

    if (ethBalance < ethers.parseEther(ETH_THRESHOLD)) {
        logger.info("[WAIT] Not enough ETH for gas to rescue token.");
        return;
    }
    
    // --- IMPROVEMENT: Dynamic Gas Fees for Flashbots bundle ---
    const feeData = await provider.getFeeData();
    const nonce = await provider.getTransactionCount(signer.address);

    const bundle = [{
        signer: signer,
        transaction: {
            to: tokenInfo.address,
            data: erc20.interface.encodeFunctionData("transfer", [SAFE_WALLET, tokenBalance]),
            gasLimit: 80000,
            maxFeePerGas: feeData.maxFeePerGas,
            maxPriorityFeePerGas: feeData.maxPriorityFeePerGas,
            nonce: nonce,
            chainId: 1,
            type: 2,
        },
    }];
    
    logger.info("[ACTION] Sending Flashbots bundle to rescue token...");
    const blockNumber = await provider.getBlockNumber();
    const res = await flashbotsProvider.sendBundle(bundle, blockNumber + 1);

    if ("error" in res) {
        logger.error(`[❌] Flashbots error: ${res.error.message}`);
    } else {
        const txHash = res.bundleTransactions[0].hash;
        await confirmTransaction(txHash, "TOKEN RESCUE");
    }
}

runRescue().catch(e => logger.error(`A critical error occurred in runRescue: ${e.message}`, { stack: e.stack }));