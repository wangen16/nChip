const test = require("node:test");
const assert = require("node:assert/strict");
const ledger = require("../lib/ledger");

test("room versions and transfer sequences increase together", () => {
  assert.deepEqual(ledger.nextRoomState({ stateVersion: 7, nextTransferSequence: 19 }), {
    stateVersion: 8,
    sequence: 20
  });
  assert.deepEqual(ledger.nextRoomState({}), { stateVersion: 1, sequence: 1 });
});

test("sequence cursors round trip without exposing cursor internals", () => {
  const encoded = ledger.encodeCursor({ sequence: 2000 }, true);
  assert.notEqual(encoded, "2000");
  assert.deepEqual(ledger.decodeCursor(encoded), { mode: "sequence", sequence: 2000 });
});

test("legacy cursors keep timestamp and id so equal timestamps cannot skip entries", () => {
  const encoded = ledger.encodeCursor({ createdAt: "2026-08-03T10:00:00.000Z", id: "transfer-b" }, false);
  assert.deepEqual(ledger.decodeCursor(encoded), {
    mode: "legacy",
    createdAt: "2026-08-03T10:00:00.000Z",
    id: "transfer-b"
  });
  assert.deepEqual(ledger.decodeCursor("2026-08-03T10:00:00.000Z"), {
    mode: "legacy-time",
    createdAt: "2026-08-03T10:00:00.000Z"
  });
});

test("snapshot comparison checks every cent and active record count", () => {
  const settlement = {
    playerNetCents: { a: -1000, b: 1000 },
    tableBalanceCents: 0,
    activeTransferCount: 2
  };
  assert.equal(ledger.snapshotsEqual({ ...settlement }, settlement, ["a", "b"]), true);
  assert.equal(ledger.snapshotsEqual({ ...settlement, tableBalanceCents: 1 }, settlement, ["a", "b"]), false);
  assert.equal(ledger.snapshotsEqual({ ...settlement, playerNetCents: { a: -999, b: 1000 } }, settlement, ["a", "b"]), false);
});
