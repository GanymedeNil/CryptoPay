/** Pure helpers about what the customer has to pay for a quote. */
import type { AssetInfo, InvoiceStatus, Quote } from "@/lib/api/types";
import { baseToDecimal, isZeroBase } from "@/lib/format/amount";

/** Statuses in which the customer can still pay (the page keeps polling). */
export function isOpenStatus(status: InvoiceStatus): boolean {
  return status === "pending" || status === "partial" || status === "confirming";
}

/** True once something has been seen on chain for this quote. */
export function hasReceivedFunds(quote: Quote): boolean {
  return !isZeroBase(quote.amount_received_base);
}

/**
 * Base units the customer still has to send: the remainder after a partial
 * payment, otherwise the full amount due.
 */
export function amountToPayBase(quote: Quote): string {
  if (hasReceivedFunds(quote) && !isZeroBase(quote.amount_remaining_base)) {
    return quote.amount_remaining_base;
  }
  return quote.amount_base;
}

/** Whole units the customer still has to send (decimal string). */
export function amountToPay(quote: Quote): string {
  if (hasReceivedFunds(quote) && !isZeroBase(quote.amount_remaining_base)) {
    return quote.amount_remaining;
  }
  return quote.amount;
}

export function uriSchemeForChain(chainId: string): string {
  return chainId.startsWith("litecoin") ? "litecoin" : "bitcoin";
}

/**
 * Builds a payment request URI for `amountBase` (used for the remainder of a
 * partial payment, since the backend's `payment_uri` carries the full amount):
 * EIP-681 for EVM, BIP-21 for Bitcoin/Litecoin, Solana Pay for Solana.
 * Tron has no standard URI → "".
 */
export function buildPaymentUri(quote: Quote, amountBase: string): string {
  switch (quote.family) {
    case "evm": {
      const chain = quote.network_id ? `@${quote.network_id}` : "";
      if (quote.contract_address) {
        return `ethereum:${quote.contract_address}${chain}/transfer?address=${quote.address}&uint256=${amountBase}`;
      }
      return `ethereum:${quote.address}${chain}?value=${amountBase}`;
    }
    case "utxo":
      return `${uriSchemeForChain(quote.chain_id)}:${quote.address}?amount=${baseToDecimal(amountBase, quote.decimals)}`;
    case "solana": {
      const amount = baseToDecimal(amountBase, quote.decimals);
      const token = quote.contract_address ? `&spl-token=${quote.contract_address}` : "";
      return `solana:${quote.address}?amount=${amount}${token}`;
    }
    case "tron":
      return "";
  }
}

/**
 * The payment request to show / open: the backend's `payment_uri` while
 * nothing was received, a rebuilt one for the remainder afterwards. "" when
 * the family has no payment URI (Tron) — callers then use the plain address.
 */
export function paymentUriFor(quote: Quote): string {
  if (!quote.payment_uri) return "";
  if (!hasReceivedFunds(quote)) return quote.payment_uri;
  return buildPaymentUri(quote, amountToPayBase(quote)) || quote.payment_uri;
}

// Only native payments share an asset with their network fee. A wallet's
// insufficient_funds error for a token does not say which balance is short.
const fundingRoutes = [
  {
    chain: "ethereum", id: "1", network: "Ethereum", from: "Base", input: "ETH",
    swap: "https://www.bitpont.com/swap/ethereum/usdc/eth/#swap-workspace",
    bridge: "https://www.bitpont.com/bridge/base/eth/ethereum/eth/#bridgeTicket",
    bnbBridge: "https://www.bitpont.com/bridge/evm-56/usdc/ethereum/eth/#bridgeTicket",
  },
  {
    chain: "base", id: "8453", network: "Base", from: "Arbitrum", input: "ETH",
    swap: "https://www.bitpont.com/swap/base/usdc/eth/#swap-workspace",
    bridge: "https://www.bitpont.com/bridge/arbitrum/eth/base/eth/#bridgeTicket",
    bnbBridge: "https://www.bitpont.com/bridge/evm-56/usdc/base/eth/#bridgeTicket",
  },
  {
    chain: "arbitrum", id: "42161", network: "Arbitrum", from: "Base", input: "ETH",
    bridge: "https://www.bitpont.com/bridge/base/eth/arbitrum/eth/#bridgeTicket",
    bnbBridge: "https://www.bitpont.com/bridge/evm-56/usdc/arbitrum/eth/#bridgeTicket",
  },
  {
    chain: "solana", id: "", network: "Solana", from: "Base", input: "USDC",
    swap: "https://www.bitpont.com/swap/usdc/sol/#swap-workspace",
    bridge: "https://www.bitpont.com/bridge/base/usdc/solana/sol/#bridgeTicket",
    bnbBridge: "https://www.bitpont.com/bridge/evm-56/usdc/solana/sol/#bridgeTicket",
  },
];

export function nativeFundingFor(quote: Quote) {
  if (
    quote.status !== "active" || quote.is_testnet !== false || quote.contract_address !== "" ||
    quote.amount_received_base !== "0" || quote.amount_remaining_base !== quote.amount_base ||
    !/^[1-9]\d*$/.test(quote.amount_base)
  ) return;
  const solana = quote.chain_id === "solana";
  if (
    quote.family !== (solana ? "solana" : "evm") || quote.decimals !== (solana ? 9 : 18) ||
    quote.symbol !== (solana ? "SOL" : "ETH") || quote.asset_id !== (solana ? "sol-solana" : `eth-${quote.chain_id}`)
  ) return;
  return fundingRoutes.find((r) => r.chain === quote.chain_id && r.id === quote.network_id);
}

/** Token standard label shown next to the network ("TRC-20", "BEP-20", …). */
export function tokenStandard(asset: Pick<AssetInfo, "family" | "chain_id" | "contract_address">): string | null {
  if (!asset.contract_address) return null;
  switch (asset.family) {
    case "tron":
      return "TRC-20";
    case "solana":
      return "SPL";
    case "evm":
      return asset.chain_id === "bsc" ? "BEP-20" : "ERC-20";
    default:
      return null;
  }
}
