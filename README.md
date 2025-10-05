# Solana Escrow Program - Deposit Script

A TypeScript implementation that interacts with a Solana escrow/vault program deployed on Devnet. This script demonstrates how to execute the deposit instruction using SPL tokens.

## Overview

This project implements a deposit functionality for the escrow program deployed at `Q5v9W72xJaP3J39EnwhPm6LBgmUPTEkSQwtqgLFQaLw` on Solana Devnet. The script handles Program Derived Address (PDA) creation, token account management, and transaction execution.

## Program Details

- **Program ID**: `Q5v9W72xJaP3J39EnwhPm6LBgmUPTEkSQwtqgLFQaLw`
- **Network**: Solana Devnet
- **Functionality**: Deposit SPL tokens into a vault using PDAs

## Project Structure

```
escrow-program/
├── package.json           # Dependencies and scripts
├── tsconfig.json         # TypeScript configuration
├── .gitignore           # Git ignore patterns
├── README.md            # Documentation
├── src/
│   ├── deposit.ts       # Main deposit script
│   ├── setup.ts         # Setup and initialization
│   └── utils.ts         # Helper functions and utilities
└── dist/                # Compiled JavaScript (generated)
```

## Prerequisites

- **Node.js** (v18 or higher)
- **Solana CLI** installed and configured for devnet
- **A Solana wallet** with sufficient SOL for transaction fees

## Installation

1. Clone and navigate to the project directory
2. Install dependencies:
   ```bash
   npm install
   ```

## Usage

### 1. Setup (First Time)

```bash
npm run setup
```

This command will:
- Request SOL airdrop if wallet balance is insufficient
- Create a test SPL token mint (if not configured)
- Set up required token accounts with proper PDA handling
- Mint test tokens to your wallet
- Display the token mint address for reference

### 2. Deposit Tokens

```bash
npm run deposit
```

Or with a custom amount:
```bash
npm run deposit -- --amount 500000
```

This command will:
- Validate all accounts and balances
- Create and send the deposit transaction
- Display transaction details and balance changes

## Available Scripts

- `npm run build` - Compile TypeScript to JavaScript
- `npm run setup` - Initial setup and token creation
- `npm run deposit` - Execute deposit transaction
- `npm run dev:setup` - Run setup with ts-node (no compilation)
- `npm run dev:deposit` - Run deposit with ts-node (no compilation)

## Implementation Details

### Vault PDA Derivation
```typescript
const [vaultPDA, bump] = PublicKey.findProgramAddressSync(
  [Buffer.from('vault'), authority.toBuffer()],
  programId
);
```

### Deposit Instruction Format
- **Discriminator**: `0` (1 byte)
- **Amount**: Little-endian u64 (8 bytes)
- **Accounts** (in order):
  1. User token account (writable)
  2. Vault token account (writable)
  3. Authority/signer (signer)
  4. Token program


## Example Output

```
🚀 Starting Solana Vault Deposit...

🌐 Connecting to: https://api.devnet.solana.com
📋 Program ID: Q5v9W72xJaP3J39EnwhPm6LBgmUPTEkSQwtqgLFQaLw

✅ All accounts validated successfully
💰 User token balance: 10.000000 tokens
🏛️  Vault token balance: 0.000000 tokens

💸 Preparing to deposit 1.000000 tokens...

🎉 Transaction successful!
📝 Signature: 5X6yZfxmSBfxmhgzkrMRTsdvobrQrZcsVsygTxFJ273c...
🔗 Explorer: https://explorer.solana.com/tx/5X6yZfxmSBfxmhgzkrMRTsdvobrQrZcsVsygTxFJ273c?cluster=devnet

📊 Final Balances:
👤 User token balance: 9.000000 tokens
🏛️  Vault token balance: 1.000000 tokens

✅ Deposit successful! 1.000000 tokens transferred to vault.
```

