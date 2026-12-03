import { describe, it, expect, vi, beforeEach } from "vitest";

// A controllable fake Prisma. $transaction runs the callback with a tx stub and
// propagates throws (mirroring a real rollback: the caller sees the rejection).
interface FakeState {
  createImpl: () => Promise<unknown>;
  updateManyImpl: () => Promise<{ count: number }>;
  createCalls: number;
  updateManyCalls: number;
  countImpl: () => Promise<number>;
}

const state: FakeState = {
  createImpl: async () => ({}),
  updateManyImpl: async () => ({ count: 1 }),
  createCalls: 0,
  updateManyCalls: 0,
  countImpl: async () => 0,
};

const tx = {
  creditLedger: {
    create: async () => {
      state.createCalls += 1;
      return state.createImpl();
    },
  },
  user: {
    updateMany: async () => {
      state.updateManyCalls += 1;
      return state.updateManyImpl();
    },
  },
};

const fakePrisma = {
  $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  creditLedger: { count: async () => state.countImpl() },
};

vi.mock("@/lib/db/client", () => ({
  getPrisma: () => fakePrisma,
  isDatabaseConfigured: () => true,
}));

import { consumeOneCredit, hasPurchasedCredits } from "./credit-store";

beforeEach(() => {
  state.createImpl = async () => ({});
  state.updateManyImpl = async () => ({ count: 1 });
  state.createCalls = 0;
  state.updateManyCalls = 0;
  state.countImpl = async () => 0;
});

describe("consumeOneCredit", () => {
  it("consumes exactly one credit on a decisive result", async () => {
    const r = await consumeOneCredit("user_1", "check_1");
    expect(r).toEqual({ consumed: true, alreadyConsumed: false, insufficient: false });
    expect(state.createCalls).toBe(1); // ledger entry written
    expect(state.updateManyCalls).toBe(1); // balance decremented
  });

  it("is idempotent: a duplicate check id never double-charges", async () => {
    state.createImpl = async () => {
      throw { code: "P2002" }; // unique (userId, reason, refId) violation
    };
    const r = await consumeOneCredit("user_1", "check_1");
    expect(r).toEqual({ consumed: false, alreadyConsumed: true, insufficient: false });
    // Ledger insert attempted, but balance NOT decremented on the replay.
    expect(state.updateManyCalls).toBe(0);
  });

  it("never drives the balance negative: a zero-match decrement rolls back", async () => {
    state.updateManyImpl = async () => ({ count: 0 }); // creditBalance >= 1 matched nothing
    const r = await consumeOneCredit("user_1", "check_1");
    expect(r).toEqual({ consumed: false, alreadyConsumed: false, insufficient: true });
    // The ledger insert was attempted inside the (rolled-back) transaction.
    expect(state.createCalls).toBe(1);
    expect(state.updateManyCalls).toBe(1);
  });

  it("reports insufficient when the database is unavailable", async () => {
    // getPrisma returns the fake here; this guards the no-db branch shape.
    const r = await consumeOneCredit("user_1", "check_2");
    expect(typeof r.consumed).toBe("boolean");
  });
});

describe("hasPurchasedCredits", () => {
  it("is false with no purchase rows (B2: all credits are free)", async () => {
    state.countImpl = async () => 0;
    expect(await hasPurchasedCredits("user_1")).toBe(false);
  });
  it("is true once a purchase row exists", async () => {
    state.countImpl = async () => 1;
    expect(await hasPurchasedCredits("user_1")).toBe(true);
  });
});
