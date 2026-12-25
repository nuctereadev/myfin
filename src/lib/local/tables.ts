/** Local user id used by every row of the single-user offline database. */
export const LOCAL_USER_ID = "local";

/**
 * All local tables in dependency order (parents before children).
 * Backups insert in this order and delete in reverse order.
 */
export const LOCAL_TABLES = [
  "user_settings",
  "user_feature",
  "category",
  "wallet_group",
  "wallet",
  "wallet_opening_balance",
  "bank_account_profile",
  "bank_card",
  "budget",
  "goal",
  "investment",
  "task",
  "payment",
  "debt",
  "wallet_reconciliation",
  "wallet_document_sequence",
  "transaction",
  "wallet_transfer",
  "budget_transfer",
  "goal_contribution",
  "debt_payment",
  "task_completion",
] as const;

export type LocalTable = (typeof LOCAL_TABLES)[number];

export function isLocalTable(name: string): name is LocalTable {
  return (LOCAL_TABLES as readonly string[]).includes(name);
}
