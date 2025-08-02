#!/bin/bash

# Function to clean up background processes when the script exits
cleanup() {
    echo -e "\nStopping background processes..."
    # The 'kill' command sends a termination signal to the specified process IDs.
    # $btc_pid and $eth_pid store the IDs of our background loops.
    kill $btc_pid $eth_pid
    echo "Bots stopped."
    exit
}

# Trap the INT (Ctrl+C) and TERM signals to run the cleanup function
trap cleanup INT TERM

# Change to the script's directory to ensure relative paths work correctly
cd "$(dirname "$0")"

echo "Starting dual-chain rescue bot in parallel mode..."
echo "Logs will be saved to btc_rescue.log and eth_rescue.log"

# Start the BTC bot loop in a background subshell
(while true; do
    # Use python3 as is standard on most Linux systems
    python3 rescue_btc.py
    sleep 15
done) &
# Get the Process ID (PID) of the last command run in the background
btc_pid=$!

# Start the ETH bot loop in a background subshell
(while true; do
    node rescue_eth.js
    sleep 15
done) &
eth_pid=$!

echo "BTC Rescue Process ID: $btc_pid"
echo "ETH Rescue Process ID: $eth_pid"
echo "Monitoring processes... Press Ctrl+C to stop."

# The 'wait' command pauses the script until the specified background jobs have exited.
# Since our jobs are infinite loops, this effectively keeps the main script alive
# until it's interrupted by the user (e.g., with Ctrl+C).
wait $btc_pid $eth_pid