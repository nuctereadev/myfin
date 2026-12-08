# MYFIN Financial Accounts Audit

Date: 2026-12-08 (local workspace audit)  
Scope: read-only architecture discovery for adding/professionalizing a Multi-Account & Wallet Management System in MyFin.  
No source code, schema, migration, config, dependency, or data changes were made.

## Evidence labels
- `VERIFIED`: confirmed directly from source files in this repository.
- `INFERRED`: reasoned conclusion based on verified code, but not explicitly guaranteed by tests/runtime.
- `UNKNOWN`: cannot be confirmed from inspected code/docs in this workspace.

## 1. High-Level Summary

- `VERIFIED` MyFin is a Next.js App Router + React + TypeScript app with Prisma/Postgres, Better Auth, Zod, Vitest, and server actions (`package.json`, `src/lib/auth.ts`, `src/lib/db.ts`, `src/lib/actions.ts`, `src/lib/pro-actions.ts`).
- `VERIFIED` The codebase already contains a substantial wallet/account system (not absent): `Wallet`, `WalletGroup`, `WalletOpeningBalance`, `WalletTransfer`, `Debt/DebtPayment`, `WalletReconciliation`, `WalletDocumentSequence` models and full UI/routes/actions for wallets, debts, reconciliation, documents, net-worth, and pro reports (`prisma/schema.prisma`, `src/app/(app)/wallets/*`, `src/app/(app)/debts/*`, `src/app/(app)/reconciliation/page.tsx`, `src/app/(app)/documents/page.tsx`, `src/app/(app)/net-worth/page.tsx`, `src/app/(app)/reports/pro/page.tsx`, `src/lib/pro-actions.ts`, `src/lib/pro-data.ts`).
- `VERIFIED` Financial records are user-scoped (`userId` on core models) and server actions/pages gate through session + entitlements/feature checks (`src/lib/session.ts`, `src/app/(app)/layout.tsx`, `src/lib/plans.ts`, `src/lib/features.ts`, `src/lib/actions.ts`, `src/lib/pro-actions.ts`).
- `VERIFIED` Money is represented as whole-Toman `BigInt` in Prisma and ledger math uses `bigint` helpers; currency (TOMAN/RIAL) is a display/input conversion layer (`prisma/schema.prisma`, `src/lib/ledger.ts`, `src/lib/currency.ts`).
- `VERIFIED` The transaction domain is more complex than a basic income/expense ledger: it includes `kind`, `paymentSource`, `walletId`, `linkedDebtId`, `affectsCash`, `affectsReports`, soft delete (`deletedAt`), verification, and system-generated settlement/adjustment flows (`prisma/schema.prisma`, `src/lib/actions.ts`, `src/lib/pro-actions.ts`, `src/lib/ledger.ts`).
- `INFERRED` The requested "Multi-Account & Wallet Management System" would mostly be an extension/hardening/redesign of an existing Pro wallet ecosystem, not a greenfield addition. Main risk is consistency across legacy (non-wallet) flows, mixed feature gates, and duplicated balance logic.
- `UNKNOWN` Real production data quality (orphan wallet refs, legacy unassigned-cash volume, historical migration completeness) cannot be confirmed from code only.

## 2. Current Architecture Overview

### Stack / runtime
- `VERIFIED` Next.js 16.1.6 App Router, React 19.2, TypeScript strict, Prisma 7 + `@prisma/adapter-pg`, Better Auth, Zod 4, Vitest 4 (`package.json`, `tsconfig.json`, `prisma.config.ts`, `src/lib/db.ts`).
- `VERIFIED` App uses server components for pages and server actions (`"use server"`) for mutations (`src/app/(app)/*/page.tsx`, `src/lib/actions.ts`, `src/lib/pro-actions.ts`).

### App structure
- `VERIFIED` Route groups: auth (`src/app/(auth)/*`), app shell (`src/app/(app)/layout.tsx`), admin (`src/app/(app)/admin/*`), finance modules (`dashboard`, `transactions`, `payments`, `goals`, `budgets`, `debts`, `wallets`, `reconciliation`, `documents`, `net-worth`, `reports`, `reports/pro`, `activity`, etc.) (`src/app` tree).
- `VERIFIED` Shared business logic is mostly in `src/lib/*` (not a separate domain/service layer). UI components under `src/components/*` call server actions or render server-fetched DTOs.
- `VERIFIED` Auth/session: Better Auth + Prisma adapter (`src/lib/auth.ts`), cookie-based optimistic proxy guard (`src/proxy.ts`), real session enforcement in server layout/pages (`src/lib/session.ts`, `src/app/(app)/layout.tsx`).

### Data-access pattern
- `VERIFIED` Prisma client singleton with PG adapter (`src/lib/db.ts`).
- `VERIFIED` Reads are performed directly in server components/libs (`src/lib/data.ts`, `src/lib/pro-data.ts`).
- `VERIFIED` Writes are server actions with Zod validation, `requireUser()`, entitlement checks, Prisma transactions for multi-step financial changes, `revalidatePath()`, and audit logging (`src/lib/actions.ts`, `src/lib/pro-actions.ts`, `src/lib/validations.ts`).
- `VERIFIED` No REST/tRPC API layer for core finance CRUD except auth/backup/export routes (`src/app/api/auth/[...all]/route.ts`, `src/app/api/backup/route.ts`, `src/app/api/export/route.ts`).

## 3. Database Schema Findings

### Core models (relevant)
- `VERIFIED` Identity/settings: `User`, `Session`, `Account`, `Verification`, `UserSettings`, `UserFeature`, `Subscription`, `PlatformSetting`, `AuditLog` (`prisma/schema.prisma`).
- `VERIFIED` Finance: `Transaction`, `Payment`, `Goal`, `GoalContribution`, `Budget`, `BudgetTransfer`, `Investment`, `Category` (`prisma/schema.prisma`).
- `VERIFIED` Wallet/account/debt/reconciliation ecosystem exists: `Wallet`, `WalletGroup`, `WalletOpeningBalance`, `WalletTransfer`, `Debt`, `DebtPayment`, `WalletReconciliation`, `WalletDocumentSequence` (`prisma/schema.prisma`).

### Transaction model (critical)
- `VERIFIED` `Transaction` stores `amount BigInt`, `type TransactionType (INCOME|EXPENSE)`, `kind TransactionKind`, `category`, `date`, `note`, `paymentId?`, `budgetId?`, `paymentSource`, `walletId?`, `linkedDebtId?`, `affectsCash`, `affectsReports`, `verifiedAt?`, `deletedAt?`, timestamps (`prisma/schema.prisma`, model `Transaction`).
- `VERIFIED` Indexes include `[userId,date]`, `[userId,category]`, `[userId,budgetId]`, `[userId,deletedAt]`, `[userId,walletId]`, `[userId,kind]`.
- `VERIFIED` This means the schema already supports wallet-linked transactions and soft-delete-aware/audit-oriented flows.

### Wallet/account models (already present)
- `VERIFIED` `Wallet`: per-user name uniqueness (`@@unique([userId,name])`), type enum (`BANK/CASH/SAVINGS/EMERGENCY/BUSINESS/INVESTMENT/CREDIT_CARD/DIGITAL/OTHER/CUSTOM`), `customType/icon/color/currency`, `initialBalance BigInt`, `description/accountNumber`, `groupId`, `isPrimary/isHidden/allowNegative`, `creditLimit`, `sortOrder`, `archivedAt`, `deletedAt` (`prisma/schema.prisma`).
- `VERIFIED` `WalletGroup`: per-user named grouping only; no balance fields (`prisma/schema.prisma`).
- `VERIFIED` `WalletOpeningBalance`: 1:1 with wallet (`walletId @unique`) storing informational opening amount/date/note (`prisma/schema.prisma`).
- `VERIFIED` `WalletTransfer`: from/to wallet FKs (`Restrict`), amount BigInt, date, note/reference, `cancelledAt` soft reversal; indexed by user/date/cancelledAt and wallet/date (`prisma/schema.prisma`).

### Debt / receivable / reconciliation models
- `VERIFIED` `Debt` supports payable/receivable, amounts BigInt, `paidAmount`, status, due/created dates, optional wallet link, attachment metadata, cancellation (`prisma/schema.prisma`).
- `VERIFIED` `DebtPayment` links debt + optional wallet + optional transaction (`transactionId @unique`) and supports reversal (`reversedAt`) (`prisma/schema.prisma`).
- `VERIFIED` `WalletReconciliation` stores calculated/actual/difference BigInt, status, reason, adjustedAmount, documentNumber, adjustment/reversal transaction IDs, dates; unique `(userId, documentNumber)` (`prisma/schema.prisma`).
- `VERIFIED` `WalletDocumentSequence` provides per-user/per-year numbering (`@@unique([userId,year])`) (`prisma/schema.prisma`).

### Money/precision/currency fields
- `VERIFIED` Monetary persisted fields are `BigInt` (Toman) across transactions, payments, goals, budgets, investments, wallet balances/limits, transfers, debts/payments, reconciliation (`prisma/schema.prisma`).
- `VERIFIED` Currency is enum `TOMAN|RIAL` on `UserSettings` and `Wallet.currency` (default TOMAN) (`prisma/schema.prisma`).
- `VERIFIED` Display conversion is centralized in `src/lib/currency.ts` (Rial displayed as Toman*10; storage back-conversion rounds).

### Migration observations
- `VERIFIED` Migration history includes wallet ecosystem and reconciliation document evolutions: `20261203180000_wallet_ecosystem/migration.sql`, `20261203200000_adjustment_documents/migration.sql` (plus earlier base/pro migrations) (`prisma/migrations/*`).
- `VERIFIED` Wallet ecosystem migration is additive (adds columns/tables/enums, backfills opening balance rows, sets primary wallet heuristically) and explicitly states ledger should still count `Wallet.initialBalance` once (`prisma/migrations/20261203180000_wallet_ecosystem/migration.sql`).
- `INFERRED` Because both wallet-level opening balance and `WalletOpeningBalance` rows exist, future refactors must preserve the "count once" invariant to avoid double-counting.
- `UNKNOWN` Whether all deployed environments have applied these migrations / match schema exactly.

## 4. Financial Logic Audit

### Transaction lifecycle (current)
- `VERIFIED` Create/update/delete implemented in server actions (`createTransaction`, `updateTransaction`, `deleteTransaction`, `src/lib/actions.ts`).
- `VERIFIED` Validation via Zod (`transactionSchema`) enforces title/amount/type/category/date/note and optional advanced fields (`paymentSource`, `walletId`, `personName`, `kind`, `refundOfId`) (`src/lib/validations.ts`, used by `src/lib/actions.ts`).
- `VERIFIED` Category ownership/type compatibility enforced (`validCategory`, `isAllowedCategoryKey`) (`src/lib/actions.ts`, `src/lib/categories.ts`).
- `VERIFIED` Wallet ownership/archived checks on writes (`ownsWallet`/`walletCashGuard`) and wallet selection is entitlement-gated (`advancedTransactionTypes`, `multipleWallets`, `thirdPartyPurchases`) (`src/lib/actions.ts`).
- `VERIFIED` Transaction kind/ledger semantics:
  - direct kinds limited to income/expense/refund/third-party purchase (`DIRECT_TRANSACTION_KINDS`, `ledgerKindFor`).
  - third-party/borrowed becomes `THIRD_PARTY_PURCHASE`, `affectsCash=false`, `affectsReports=true`.
  - system kinds (transfer/debt settlements/adjustment etc.) are blocked from direct create/update/delete (`SYSTEM_TRANSACTION_KINDS`, guards in create/update/delete) (`src/lib/actions.ts`).
- `VERIFIED` Third-party purchase auto-creates/cancels linked payable `Debt` and links transaction (`linkedDebtId`) inside DB transaction (`src/lib/actions.ts`).
- `VERIFIED` Soft delete is used for transactions (`deletedAt` set) and audit log entries are written for create/update/delete (`src/lib/actions.ts`, `src/lib/activity.ts`).
- `VERIFIED` Legacy payment sync adjusts `Payment.paidAmount/paidAt` when linked transaction changes/deletes (`syncLegacyPayment`, transaction actions).

### Balance / cash-flow computation
- `VERIFIED` Canonical low-level money formulas live in `src/lib/ledger.ts` (`cashDelta`, `reportIncome/reportExpense`, `walletBalance`, `walletTotals`, reconciliation/debt helpers). Functions ignore `deletedAt` rows and use bigint.
- `VERIFIED` Wallet balance computation in Pro layer recomputes from `initialBalance + cash transactions + transfersIn - transfersOut` (excluding cancelled transfers; cash-only tx) (`getWalletOverview`, `getWalletFundsState`, `getWalletDetail` in `src/lib/pro-data.ts`; also `walletBalanceIn` in `src/lib/pro-actions.ts`).
- `VERIFIED` "Unassigned cash" (cash-affecting transactions with `walletId = null`) is included in overview totals as `unassignedCash` and added to total cash (`src/lib/pro-data.ts#getWalletOverview`, `walletTotals` usage).
- `VERIFIED` Global dashboard/report balance snapshots also include unassigned cash by summing cash deltas over all cash transactions, not only wallet-assigned rows (`src/lib/envelopes.ts#loadEnvelopeData`, `src/lib/data.ts#getDashboardData`).
- `INFERRED` There are multiple balance-computation implementations (ledger helpers + envelopes + pro-data + actions-local guards). They appear consistent but create drift risk if wallet semantics change.

### Transfers / reconciliation / debt settlement logic
- `VERIFIED` Wallet transfers are separate `WalletTransfer` records (not income/expense transactions), with ownership/archived checks, same-wallet prevention, insufficient-funds guard on source (unless credit/allowNegative), and soft cancellation (`createWalletTransfer/updateWalletTransfer/cancelWalletTransfer` in `src/lib/pro-actions.ts`).
- `VERIFIED` Transfer updates are implemented as cancel-old + create-new inside a transaction (audit note records this pattern) (`updateWalletTransfer` in `src/lib/pro-actions.ts`).
- `VERIFIED` Debts/receivables support create/update/cancel, settlement payments, and reversal. Settlements create linked `Transaction` rows (`DEBT_REPAYMENT` / `RECEIVABLE_COLLECTION`) with `affectsCash=true`, `affectsReports=false` and linked `DebtPayment` (`src/lib/pro-actions.ts`).
- `VERIFIED` Reconciliation records store snapshot (`calculatedBalance/actualBalance/difference`), can verify transactions, create partial/full adjustment transactions (`kind=ADJUSTMENT`, affectsCash true, affectsReports false), support reversal, draft edit/delete before posting (`src/lib/pro-actions.ts`).
- `VERIFIED` Adjustment document numbers are generated per Jalali year sequence (`WalletDocumentSequence`) and stored on reconciliation rows (`nextDocumentNumber` / adjust flow in `src/lib/pro-actions.ts`).

### Reporting / net worth / charts
- `VERIFIED` Dashboard/reporting uses `affectsReports`/`affectsCash` filters and category/date aggregations (`src/lib/data.ts`, `src/lib/pro-data.ts#getAdvancedReports`).
- `VERIFIED` Net worth combines cash wallets (+ unassigned cash), investments (investment records + investment wallets), receivables remaining, and liabilities (payables + credit-card outstanding) (`src/lib/pro-data.ts#getNetWorthOverview`).
- `VERIFIED` Pro reports page and documents/reconciliation/activity pages are server-rendered and entitlement-gated (`src/app/(app)/reports/pro/page.tsx`, `src/app/(app)/documents/page.tsx`, `src/app/(app)/reconciliation/page.tsx`, `src/app/(app)/activity/page.tsx`).

### Soft delete / historical preservation
- `VERIFIED` Soft delete is used for transactions (`deletedAt`) and wallets (`deletedAt` + archivedAt semantics), while some entities use cancellation/reversal flags (`WalletTransfer.cancelledAt`, `Debt.cancelledAt/status`, `DebtPayment.reversedAt`, reconciliation reversal fields) (`prisma/schema.prisma`, `src/lib/actions.ts`, `src/lib/pro-actions.ts`).
- `VERIFIED` Audit logging is append-only (`AuditLog` create) for many financial actions including wallet/debt/reconciliation/transaction events (`src/lib/activity.ts`, usages in actions/pro-actions).

## 5. Existing Wallet / Account / Money-Container Signals

- `VERIFIED` Wallet system already exists end-to-end:
  - Schema: `Wallet*`, `Debt*`, `WalletReconciliation*` (`prisma/schema.prisma`).
  - Actions: create/update/archive/restore/delete/set primary/visibility/reorder/group CRUD/transfer/reconciliation (`src/lib/pro-actions.ts`).
  - Read models: overview/detail/options/funds state (`src/lib/pro-data.ts`).
  - UI: wallets list/detail pages, transfer form, reconciliation panel, documents center, debts pages, net worth, activity (`src/app/(app)/wallets/*`, `src/components/pro/*`, related app pages).
- `VERIFIED` "Account/card/bank" specific first-class models do **not** exist separately; bank/card concepts are represented by `Wallet.type` + wallet metadata fields (`accountNumber`, `creditLimit`, `customType`) (`prisma/schema.prisma`, `src/lib/pro-constants.ts`).
- `VERIFIED` User settings/model do not include a default wallet pointer; primary wallet is stored on `Wallet.isPrimary` and selected in UI by query (`src/lib/pro-data.ts`, `src/app/(app)/layout.tsx`).
- `VERIFIED` No `WalletBalanceSnapshot`/ledger-posting table exists; balances are derived dynamically from transactions/transfers/opening balances (`prisma/schema.prisma`, `src/lib/pro-data.ts`).
- `INFERRED` Existing "wallet" implementation is already the project's "account/container" abstraction; adding another parallel Account model would likely duplicate concepts unless deliberately migrated.

## 6. Frontend Integration Points

### Pages/routes likely impacted by future account/wallet work
- `VERIFIED` Transaction UX: `src/app/(app)/transactions/page.tsx` (list/filter/pagination), `src/components/forms/TransactionForm.tsx` (type/category/amount/date/note + advanced wallet/paymentSource/person/refund controls), modal wiring in `src/components/modals/*`.
- `VERIFIED` Dashboard shell/cards: `src/app/(app)/dashboard/page.tsx` (uses wallet snapshot + recent transactions) and `src/components/shell/AppShell.tsx` (shows primary wallet/cash balance in side panel).
- `VERIFIED` Wallet screens: `src/app/(app)/wallets/page.tsx`, `src/app/(app)/wallets/[id]/page.tsx`, `src/components/pro/WalletsPageShell.tsx`, `WalletCard.tsx`, `WalletForm.tsx`, `WalletTransferForm.tsx`, `ArchiveWalletButton.tsx`.
- `VERIFIED` Debt/reconciliation/net worth/reports/activity screens: `src/app/(app)/debts/*`, `reconciliation/page.tsx`, `documents/page.tsx`, `net-worth/page.tsx`, `reports/pro/page.tsx`, `activity/page.tsx` and corresponding `src/components/pro/*`.
- `VERIFIED` Settings/billing/admin/feature pages influence availability/gating: `src/app/(app)/settings/*`, `src/app/(app)/billing/*`, `src/app/(app)/admin/*`.

### Components/services/hooks handling transaction forms and summaries
- `VERIFIED` Transaction modal/form path: `src/components/modals/ModalProvider.tsx` + `types.ts` -> `src/components/forms/TransactionForm.tsx` -> server actions `createTransaction/updateTransaction` (`src/lib/actions.ts`).
- `VERIFIED` Wallet form/transfer UI uses server actions directly (`src/components/pro/WalletForm.tsx`, `WalletTransferForm.tsx`, `WalletCard.tsx`).
- `VERIFIED` Data aggregation/services: `src/lib/data.ts` (dashboard/transactions/reports basics), `src/lib/pro-data.ts` (wallet/debt/reconciliation/net-worth/pro reports/activity), `src/lib/envelopes.ts` (balance/available cash snapshot).
- `VERIFIED` No client-side global finance store/hook layer for balances; pages fetch server-side and pass props.

### State management pattern
- `VERIFIED` Predominantly server-components + server-actions + `revalidatePath` + local component state (`useState/useTransition`) and toasts. No Redux/Zustand/React Query detected in inspected areas (`package.json`, components/actions patterns).
- `INFERRED` Adding richer account UX (optimistic balance updates, cross-page selectors) may require new shared client state or query abstractions, but current architecture does not have them.

## 7. Gaps / Risks

### Schema risks
- `VERIFIED` `Wallet.currency` exists but transaction amounts are always interpreted/stored as whole Toman with no currency field on `Transaction/Transfer/Debt` (`prisma/schema.prisma`, `src/lib/currency.ts`, `src/lib/actions.ts`).
- `VERIFIED` `Wallet.isPrimary` is not enforced unique per user in schema (only app logic updates) (`prisma/schema.prisma`, `src/lib/pro-actions.ts#setPrimaryWallet/ensurePrimaryWallet`).
- `VERIFIED` `Transaction.walletId` is optional and many legacy paths still work without wallet assignment (`prisma/schema.prisma`, `src/lib/actions.ts`, `src/lib/data.ts`, `src/lib/envelopes.ts`).
- `INFERRED` A "professional multi-account" design may require stronger invariants (single primary wallet per user, archival constraints, transfer immutability rules, currency policy) than currently enforced at DB level.

### Business-logic risks
- `VERIFIED` Balance logic is duplicated across multiple modules (`ledger.ts`, `pro-data.ts`, `pro-actions.ts`, `envelopes.ts`, `data.ts`).
- `VERIFIED` Wallet deletion is blocked only when balance/history references/counts exist and also rewrites name for uniqueness; archived wallets are excluded in many selectors but historical data remains linked (`deleteWallet`, `getWalletOverview` in pro-actions/pro-data).
- `VERIFIED` Transfers are modeled separately from `Transaction` table (good for semantics) but this means all balance/report consumers must remember to include transfers; current code does in wallet/pro-data paths but not all general transaction UIs surface them.
- `VERIFIED` Transaction list page (`/transactions`) shows only `Transaction` rows and no wallet/transfer context columns (`src/app/(app)/transactions/page.tsx`, `src/lib/data.ts#getTransactions`).
- `INFERRED` Introducing account-first workflows may expose inconsistencies between "transactions" UI and "wallet ledger" reality (transfers/debt settlements/adjustments are special kinds/other tables).

### Migration/backfill risks
- `VERIFIED` Existing migration backfills `WalletOpeningBalance` rows and sets one primary wallet per user; it also preserves legacy balances by keeping `initialBalance` authoritative (`20261203180000_wallet_ecosystem/migration.sql`).
- `INFERRED` Any future migration that changes balance source-of-truth (e.g., derive from opening-balance table only, or backfill walletId on old transactions) risks double-counting or historical reinterpretation.
- `UNKNOWN` Volume/shape of legacy null-`walletId` transactions and how users expect them to map into wallets.

### UX consistency / performance / security risks
- `VERIFIED` Some APIs are feature-gated in UI but not all equivalent server actions follow identical gating patterns (e.g., transaction create checks entitlements; some wallet actions rely on "multipleWallets" gate but wallet UX is also coupled to Pro feature flags in nav/layout).
- `VERIFIED` `getWalletOverview()` loads all cash transactions/transfers for a user and aggregates in memory; `getDashboardData()` also performs multiple broad queries (`src/lib/pro-data.ts`, `src/lib/data.ts`).
- `INFERRED` This is acceptable at small scale but may become a hotspot as wallet/transaction counts grow.
- `VERIFIED` Backup/export endpoints include wallet/debt/reconciliation data and are scoped to current user + entitlement checks (`src/app/api/backup/route.ts`, `src/app/api/export/route.ts`).
- `UNKNOWN` No explicit rate-limiting/abuse controls for financial server actions were reviewed (not visible in inspected files).

## 8. Safe Insertion Points

- `VERIFIED` Schema evolution: `prisma/schema.prisma` + new additive migration(s) under `prisma/migrations/*` (keep additive/backfillable; preserve money invariants).
- `VERIFIED` Server-side domain logic:
  - Transaction flows: `src/lib/actions.ts` (create/update/delete, guards, wallet/debt side effects).
  - Wallet/debt/reconciliation flows: `src/lib/pro-actions.ts`.
  - Read models/aggregations: `src/lib/pro-data.ts`, `src/lib/data.ts`, `src/lib/envelopes.ts`.
  - Shared formulas/types: `src/lib/ledger.ts`, `src/lib/pro-constants.ts`, `src/lib/validations.ts`.
- `VERIFIED` Access/feature gating: `src/lib/plans.ts` (entitlements), `src/lib/features.ts` / `feature-defs.ts` (module visibility), `src/app/(app)/layout.tsx` (shell data/gating), `src/proxy.ts` (route guard only).
- `VERIFIED` UI integration points:
  - Transaction create/edit UI: `src/components/forms/TransactionForm.tsx`, modal types/provider.
  - Wallet management UI: `src/components/pro/Wallet*.tsx`, `src/app/(app)/wallets/*`.
  - Dashboard/nav summaries: `src/app/(app)/dashboard/page.tsx`, `src/components/shell/AppShell.tsx`.
  - Related finance screens: debts/reconciliation/documents/net-worth/reports/activity pages.
- `VERIFIED` Tests: `tests/ledger.test.ts` exists; add wallet/transfer/reconciliation/action-level tests under `tests/`.
- `INFERRED` Safest implementation strategy is to extend existing wallet/pro modules and centralize balance/ownership rules before adding new account abstractions or UI surfaces.

## 9. Suggested Implementation Order

1. `INFERRED` **Define canonical account/wallet domain rules (no behavior change):** document invariants for opening balance, primary wallet, archival/deletion, transfer immutability/reversal, wallet assignment rules for transactions, and currency policy.
2. `INFERRED` **Centralize balance and ownership helpers:** consolidate duplicated balance calculations/guards (`pro-data`, `pro-actions`, `envelopes`, `actions`) around shared ledger-oriented functions to reduce drift.
3. `INFERRED` **Schema hardening (additive):** only if needed for "professional" requirements (e.g., DB-level primary-wallet uniqueness constraint strategy, additional indexes/constraints, explicit default-wallet selection semantics) with safe backfill/migration plan.
4. `INFERRED` **Server action/API consistency pass:** align entitlement checks and error semantics across wallet/transaction/debt/reconciliation actions; ensure all money-moving paths enforce same wallet status/cash guards.
5. `INFERRED` **UI integration pass:** improve transaction/wallet linkage surfacing (transaction list/detail context, transfer visibility, wallet selectors/defaults) without breaking legacy null-wallet data.
6. `INFERRED` **Backfill/compatibility tooling:** optional admin/dev migration path for legacy unassigned transactions to wallets (dry-run + auditable), preserving history.
7. `INFERRED` **Tests and regression coverage:** add unit/integration tests for wallet guards, transfer/reconciliation invariants, multi-wallet dashboard/net-worth consistency, and legacy null-wallet compatibility.
8. `INFERRED` **Performance/observability follow-up:** optimize overview aggregation queries and add monitoring/logging for money-movement failures.

## 10. Open Questions / Unknowns

- `UNKNOWN` Is the product goal to expose the existing "Wallet" entity as "Account/Wallet" UX, or to introduce a new separate Account model alongside wallets?
- `UNKNOWN` Should legacy transactions with `walletId = null` remain valid long-term, or be backfilled/assigned to a default wallet?
- `UNKNOWN` Should users be able to change wallet currency after creation, and how should multi-currency balances roll up (currently storage/ledger assumes Toman)?
- `UNKNOWN` Are transfers intended to remain a separate table only, or also appear in transaction history views with unified filtering/export semantics?
- `UNKNOWN` What is the expected behavior for deleting/archiving a primary wallet when it is the only wallet / when linked to debts or reconciliation history?
- `UNKNOWN` Should credit-card limits affect spending warnings/available credit UX beyond current liability/balance calculations?
- `UNKNOWN` Are there production constraints (DB size, row counts, performance SLAs) that require snapshot/materialized balance strategies?
- `UNKNOWN` Is there an existing product requirement for account opening date/bank metadata/import IDs beyond current `accountNumber`/`description` fields?

## 11. Final Audit Verdict

- `VERIFIED` **A wallet/account subsystem already exists and is materially implemented** (schema, migrations, actions, read models, UI, tests for ledger math).
- `INFERRED` The safest path is to evolve the current wallet ecosystem into the desired "professional multi-account & wallet management" UX/guarantees rather than creating a parallel structure.
- `VERIFIED` Main technical risks for further work are balance-logic duplication, legacy null-wallet compatibility, incomplete DB-level invariants (notably primary-wallet uniqueness/currency semantics), and cross-screen consistency for transfer/debt/adjustment flows.
- `UNKNOWN` Final implementation scope depends on product decisions about terminology (account vs wallet), legacy data migration, and multi-currency/default-wallet behavior.

## 12. Appendix: File References

### Core architecture / config
- `package.json` (stack/scripts/deps)
- `tsconfig.json`
- `prisma.config.ts`
- `src/lib/db.ts`
- `src/lib/auth.ts`
- `src/lib/session.ts`
- `src/proxy.ts`
- `src/app/(app)/layout.tsx`

### Schema / migrations
- `prisma/schema.prisma` (all models/enums, wallet/debt/reconciliation/transaction fields)
- `prisma/migrations/20261203180000_wallet_ecosystem/migration.sql`
- `prisma/migrations/20261203200000_adjustment_documents/migration.sql`
- `prisma/migrations/20261203120000_pro_financial_upgrade/migration.sql`

### Financial logic / domain helpers
- `src/lib/actions.ts` (transaction CRUD, guards, payment/budget/goal/investment actions)
- `src/lib/pro-actions.ts` (wallet/group/transfer/debt/reconciliation actions)
- `src/lib/pro-data.ts` (wallet/debt/reconciliation/net-worth/report/activity read models)
- `src/lib/data.ts` (dashboard/transactions/reports base aggregations)
- `src/lib/envelopes.ts` (wallet snapshot / available balance / budget linkage)
- `src/lib/ledger.ts` (money math, cash/report deltas, wallet/debt/reconciliation formulas)
- `src/lib/currency.ts` (Toman/Rial display+storage conversion)
- `src/lib/validations.ts` (Zod schemas for transaction/wallet/debt/reconciliation)
- `src/lib/plans.ts` (entitlements)
- `src/lib/features.ts`, `src/lib/feature-defs.ts` (feature visibility/plan lock)
- `src/lib/categories.ts`, `src/lib/pro-constants.ts`, `src/lib/activity.ts`

### Frontend integration points
- `src/app/(app)/transactions/page.tsx`
- `src/components/forms/TransactionForm.tsx`
- `src/components/modals/ModalProvider.tsx`
- `src/components/modals/types.ts`
- `src/app/(app)/wallets/page.tsx`
- `src/app/(app)/wallets/[id]/page.tsx`
- `src/components/pro/WalletsPageShell.tsx`
- `src/components/pro/WalletForm.tsx`
- `src/components/pro/WalletCard.tsx`
- `src/components/pro/WalletTransferForm.tsx`
- `src/components/pro/WalletDetailPanel.tsx` (exists in folder listing) / wallet detail UI composition
- `src/app/(app)/debts/page.tsx`
- `src/app/(app)/debts/[id]/page.tsx`
- `src/app/(app)/reconciliation/page.tsx`
- `src/components/pro/ReconciliationPanel.tsx`
- `src/app/(app)/documents/page.tsx`
- `src/components/pro/DocumentsCenter.tsx`
- `src/app/(app)/net-worth/page.tsx`
- `src/app/(app)/reports/pro/page.tsx`
- `src/app/(app)/activity/page.tsx`
- `src/components/shell/AppShell.tsx`
- `src/app/(app)/dashboard/page.tsx`

### APIs / export surfaces
- `src/app/api/auth/[...all]/route.ts`
- `src/app/api/backup/route.ts`
- `src/app/api/export/route.ts`

### Tests
- `tests/ledger.test.ts` (wallet/transfer/reconciliation/debt math scenarios)
- `tests/features.test.ts`, `tests/entitlements.test.ts` (gating/feature behavior)
- `tests/accounting.test.ts`, `tests/payment-status.test.ts`, etc. (indirect finance behavior)
