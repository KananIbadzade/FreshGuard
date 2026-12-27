import { isDeepStrictEqual } from "node:util";
import { api, attempt, check, convex, done } from "./lib.mjs";

const pick = (row) =>
  row && { available: row.available, pricePerHour: row.pricePerHour, version: row.version };

async function h100() {
  const items = await convex.query(api.inventory.list, {});
  return pick(items.find((item) => item.sku === "H100"));
}

const { h100Version, a100Version } = await convex.mutation(api.inventory.resetDemo, {});
const seed = (await convex.query(api.inventory.list, {})).map((item) => ({
  sku: item.sku,
  ...pick(item),
}));
check(
  "reset seeds H100 at $5 and A100 at $3",
  isDeepStrictEqual(seed, [
    { sku: "H100", available: 1, pricePerHour: 5, version: h100Version },
    { sku: "A100", available: 2, pricePerHour: 3, version: a100Version },
  ]),
  seed,
);

const repriced = await convex.mutation(api.inventory.externalReprice, {
  sku: "H100",
  pricePerHour: 10,
});
check(
  "reprice H100 -> $10 advances the version",
  isDeepStrictEqual(repriced, { sku: "H100", pricePerHour: 10, version: h100Version + 1 }),
  repriced,
);

const guarded = await attempt(
  convex.mutation(api.inventory.reserveGuarded, { sku: "H100", expectedVersion: h100Version }),
);
check("guarded reserve with the old version is rejected", !guarded.ok, guarded);
check(
  "rejection payload is exact STALE_DEPENDENCY",
  isDeepStrictEqual(guarded.data, {
    code: "STALE_DEPENDENCY",
    sku: "H100",
    observedVersion: h100Version,
    currentVersion: h100Version + 1,
    requiredAction: "READ_AND_REPLAN",
  }),
  guarded.data,
);

const afterReject = await h100();
check(
  "rejected write leaves H100 at one unit and $10",
  isDeepStrictEqual(afterReject, { available: 1, pricePerHour: 10, version: h100Version + 1 }),
  afterReject,
);
const commitsAfterReject = (await convex.query(api.inventory.events, {})).filter(
  (row) => row.kind === "COMMIT",
);
check("rejected write logs no COMMIT", commitsAfterReject.length === 0, commitsAfterReject);

const unguarded = await attempt(convex.mutation(api.inventory.reserveUnguarded, { sku: "H100" }));
check(
  "unguarded reserve commits H100 at $10 and advances the version",
  unguarded.ok &&
    isDeepStrictEqual(unguarded.value, {
      success: true,
      sku: "H100",
      pricePerHour: 10,
      available: 0,
      version: h100Version + 2,
    }),
  unguarded,
);

const soldOut = await attempt(convex.mutation(api.inventory.reserveUnguarded, { sku: "H100" }));
check(
  "unguarded reserve on empty stock throws INSUFFICIENT_INVENTORY",
  !soldOut.ok && soldOut.data?.code === "INSUFFICIENT_INVENTORY",
  soldOut,
);
const afterSoldOut = await h100();
check(
  "stock never goes negative",
  isDeepStrictEqual(afterSoldOut, { available: 0, pricePerHour: 10, version: h100Version + 2 }),
  afterSoldOut,
);

await convex.mutation(api.inventory.logEvent, {
  kind: "STALE",
  sku: "H100",
  mode: "on",
  runId: "test-writes",
  detail: JSON.stringify(guarded.data),
});
const logged = (await convex.query(api.inventory.events, {})).find(
  (row) => row.runId === "test-writes",
);
check(
  "logEvent inserts an event with mode and runId",
  logged?.kind === "STALE" && logged?.mode === "on",
  logged,
);

const beforeReset = await h100();
await convex.mutation(api.inventory.resetDemo, {});
const afterReset = await h100();
check("reset advances the version and restores stock and price", isDeepStrictEqual(
  afterReset,
  { available: 1, pricePerHour: 5, version: beforeReset.version + 1 },
), afterReset);

await convex.mutation(api.inventory.resetDemo, {});
const staleAcrossReset = await attempt(convex.mutation(api.inventory.reserveGuarded, {
  sku: "H100",
  expectedVersion: afterReset.version,
}));
check("an observation from before reset stays stale", staleAcrossReset.data?.code === "STALE_DEPENDENCY", staleAcrossReset);

await convex.mutation(api.inventory.externalReprice, { sku: "H100", pricePerHour: 12 });
const skippedReprice = await convex.mutation(api.inventory.externalReprice, {
  sku: "H100",
  pricePerHour: 10,
  expectedVersion: afterReset.version,
});
check("the scripted reprice leaves a newer price alone", skippedReprice === null && (await h100()).pricePerHour === 12);

await convex.mutation(api.inventory.resetDemo, {});
done("test:writes");
