import os
import requests
import logging
from bitcoinlib.wallets import Wallet
from dotenv import load_dotenv

# --- Configuration ---
load_dotenv()
BTC_PRIVATE_KEY = os.getenv("BTC_PRIVATE_KEY")
SAFE_BTC_ADDRESS = os.getenv("SAFE_BTC_ADDRESS")

# --- IMPROVEMENT: Setup proper logging ---
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler("btc_rescue.log"),
        logging.StreamHandler()
    ]
)

# --- IMPROVEMENT: Dynamic Fee Estimation ---
def get_btc_fee_rate():
    """Fetches recommended fee rate from mempool.space API (sats/vB)."""
    try:
        response = requests.get("https://mempool.space/api/v1/fees/recommended")
        response.raise_for_status()
        fees = response.json()
        # Using half-hour fee for a good balance of cost and confirmation time
        return fees['halfHourFee']
    except Exception as e:
        logging.error(f"Could not fetch BTC fee rate, defaulting to 10 sats/vB. Error: {e}")
        return 10  # Fallback fee rate

def main():
    if not BTC_PRIVATE_KEY or not SAFE_BTC_ADDRESS:
        logging.error("BTC private key or safe address not found in .env file.")
        return

    try:
        # --- IMPROVEMENT: In-memory wallet, no disk I/O ---
        logging.info("Creating in-memory BTC wallet...")
        wallet = Wallet.create("temp_wallet", keys=BTC_PRIVATE_KEY, witness_type='segwit', network='bitcoin', in_memory=True)
        
        balance = wallet.balance()
        logging.info(f"Balance: {balance} satoshis")

        # Typical P2WPKH transaction is ~140 vB
        estimated_tx_size_vb = 140
        fee_rate_sats_per_vb = get_btc_fee_rate()
        estimated_fee = int(estimated_tx_size_vb * fee_rate_sats_per_vb)

        if balance > estimated_fee:
            send_amount = balance - estimated_fee
            logging.info(f"Dynamic fee estimate: {estimated_fee} sats ({fee_rate_sats_per_vb} sats/vB)")
            logging.info(f"[ACTION] Sending {send_amount} sats to safe wallet...")
            
            tx = wallet.send_to(SAFE_BTC_ADDRESS, send_amount, fee=estimated_fee)
            logging.info(f"[✅] TX broadcasted: {tx.txid}")
        else:
            logging.info("[WAIT] Not enough BTC to cover estimated dynamic fee.")
            
    except Exception as e:
        logging.error(f"An unexpected error occurred: {e}", exc_info=True)

if __name__ == "__main__":
    main()