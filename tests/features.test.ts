import { describe, expect, it } from "vitest";
import {
  FEATURES,
  FEATURE_MAP,
  buildFeatureStates,
  navItemEnabled,
  NAV_FEATURE,
  type FeatureKey,
  type FeatureState,
} from "@/lib/feature-defs";

type FeatureMap = Record<FeatureKey, FeatureState>;

function index(states: FeatureState[]): FeatureMap {
  return Object.fromEntries(states.map((s) => [s.key, s])) as FeatureMap;
}

function stored(entries: Array<[string, boolean]>) {
  return new Map(entries);
}

describe("feature management defaults", () => {
  it("keeps everyday essentials on and advanced modules off by default", () => {
    // Spec: default-enabled = income/expense, basic wallet, basic overview,
    // basic transaction history. Those are core nav and have no feature key,
    // so every *managed* module starts from its own declared default.
    const states = buildFeatureStates(stored([]), "PRO");
    const byKey = index(states);

    // Advanced modules are default-disabled so the first experience is simple.
    expect(byKey.multiWallets.enabled).toBe(false);
    expect(byKey.debts.enabled).toBe(false);
    expect(byKey.documents.enabled).toBe(false);
    expect(byKey.reconciliation.enabled).toBe(false);
    expect(byKey.analytics.enabled).toBe(false);
    expect(byKey.budgets.enabled).toBe(false);
    // Payments (bills, installments, debts) stay on: they are everyday work.
    expect(byKey.recurring.enabled).toBe(true);
    expect(byKey.goals.enabled).toBe(false);
    expect(byKey.tasks.enabled).toBe(false);
    expect(byKey.reminders.enabled).toBe(false);
    expect(byKey.documentArchive.enabled).toBe(false);
    expect(byKey.exports.enabled).toBe(false);

    // First login: no stored rows, so defaults apply and are marked as such.
    expect(states.every((s) => s.isDefault)).toBe(true);
    // Core navigation (dashboard, transactions, reports, activity…) has no
    // feature key and therefore never disappears.
    for (const href of ["/dashboard", "/transactions", "/reports", "/activity", "/net-worth"]) {
      expect(navItemEnabled({}, href)).toBe(true);
    }
  });

  it("marks Pro-only modules as locked for Free users", () => {
    const free = buildFeatureStates(stored([]), "FREE");
    const byKey = index(free);

    expect(byKey.multiWallets.lockedByPlan).toBe(true);
    expect(byKey.documents.lockedByPlan).toBe(true);
    expect(byKey.exports.lockedByPlan).toBe(true);

    // Non-Pro modules stay usable on Free.
    expect(byKey.budgets.lockedByPlan).toBe(false);
    expect(byKey.goals.lockedByPlan).toBe(false);
    expect(byKey.recurring.lockedByPlan).toBe(false);
    expect(byKey.tasks.lockedByPlan).toBe(false);

    // Pro users see nothing locked.
    const pro = buildFeatureStates(stored([]), "PRO");
    expect(pro.every((s) => !s.lockedByPlan)).toBe(true);
  });

  it("restores stored preferences over defaults, per user and persistent", () => {
    // Simulates a second device: rows already stored in the DB.
    const rows = stored([
      ["multiWallets", true],
      ["documents", true],
      ["budgets", false],
    ]);
    const states = buildFeatureStates(rows, "PRO");
    const byKey = index(states);

    expect(byKey.multiWallets.enabled).toBe(true);
    expect(byKey.multiWallets.isDefault).toBe(false);
    expect(byKey.documents.enabled).toBe(true);
    // Explicitly disabled beats the default.
    expect(byKey.budgets.enabled).toBe(false);
    expect(byKey.budgets.isDefault).toBe(false);
    // Untouched modules still follow the default.
    expect(byKey.debts.enabled).toBe(false);
    expect(byKey.debts.isDefault).toBe(true);
  });

  it("disabling a module only flips visibility — never its data or entitlement", () => {
    const rows = stored([
      ["multiWallets", false],
      ["documents", false],
      ["debts", false],
    ]);
    const states = buildFeatureStates(rows, "PRO");
    const byKey = index(states);
    expect(byKey.multiWallets.enabled).toBe(false);
    expect(byKey.documents.enabled).toBe(false);
    expect(byKey.debts.enabled).toBe(false);
    // The definitions still exist: re-enabling is always possible.
    expect(FEATURES).toHaveLength(13);
    expect(FEATURE_MAP.documents.href).toBe("/documents");
    // Locked state is derived from the plan, not from the toggle.
    expect(states.find((s) => s.key === "multiWallets")?.lockedByPlan).toBe(false);
  });

  it("exposes the Pro-only floating calculator as an activatable module", () => {
    const states = buildFeatureStates(stored([]), "PRO");
    const byKey = index(states);
    expect(byKey.calculator.enabled).toBe(false);
    expect(byKey.calculator.requiresPro).toBe(true);
    expect(byKey.calculator.lockedByPlan).toBe(false);
    expect(byKey.calculator.label).toBe("Floating Calculator");

    const free = buildFeatureStates(stored([]), "FREE");
    expect(index(free).calculator.enabled).toBe(false);
    expect(index(free).calculator.lockedByPlan).toBe(true);
  });

  it("has unique stable keys and valid categories", () => {
    const keys = FEATURES.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const feature of FEATURES) {
      expect(["core", "wallets", "planning", "reports"]).toContain(feature.category);
      expect(feature.title.length).toBeGreaterThan(0);
      expect(feature.description.length).toBeGreaterThan(0);
    }
  });
});

describe("navigation gating", () => {
  it("hides only the nav items whose module is off", () => {
    const enabled: Record<string, boolean> = {
      multiWallets: false,
      debts: true,
      documents: false,
      reconciliation: false,
      budgets: false,
      goals: false,
      recurring: false,
      analytics: false,
    };

    expect(navItemEnabled(enabled, "/wallets")).toBe(false);
    expect(navItemEnabled(enabled, "/debts")).toBe(true);
    expect(navItemEnabled(enabled, "/documents")).toBe(false);
    expect(navItemEnabled(enabled, "/reconciliation")).toBe(false);
    expect(navItemEnabled(enabled, "/budgets")).toBe(false);
    expect(navItemEnabled(enabled, "/goals")).toBe(false);
    expect(navItemEnabled(enabled, "/payments")).toBe(false);
    expect(navItemEnabled(enabled, "/tasks")).toBe(true);
    expect(navItemEnabled({ tasks: false }, "/tasks")).toBe(false);
    expect(navItemEnabled(enabled, "/reports/pro")).toBe(false);

    // Untouched / unmapped items stay visible.
    expect(navItemEnabled(enabled, "/dashboard")).toBe(true);
    expect(navItemEnabled(enabled, "/transactions")).toBe(true);
    expect(navItemEnabled(enabled, "/net-worth")).toBe(true);
    expect(navItemEnabled(enabled, "/activity")).toBe(true);
    expect(navItemEnabled(enabled, "/reports")).toBe(true);
  });

  it("treats a missing map entry as enabled (fail-open, never hides core nav)", () => {
    expect(navItemEnabled({}, "/wallets")).toBe(true);
    expect(navItemEnabled({}, "/dashboard")).toBe(true);
  });

  it("only maps known feature keys", () => {
    for (const key of Object.values(NAV_FEATURE)) {
      expect(FEATURE_MAP[key as FeatureKey]).toBeDefined();
    }
  });
});
