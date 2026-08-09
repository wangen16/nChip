const test = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../lib/policy");
const calc = require("../lib/calc");
const roomList = require("../lib/room-list");

test("nickname normalization only trims and limits to 12 characters", () => {
  assert.equal(policy.normalizeNickname("  Alice  "), "Alice");
  assert.equal(policy.normalizeNickname("abcdefghijklmnop"), "abcdefghijkl");
  assert.equal(Array.from(policy.normalizeNickname("一二三四五六七八九十🀄玩家")).length, 12);
  assert.notEqual(policy.hashId("room", "Alice"), policy.hashId("room", "alice"));
});

test("default avatar color is stable for the same openid", () => {
  assert.equal(policy.avatarColorFor("user-a"), policy.avatarColorFor("user-a"));
  assert.ok(policy.AVATAR_COLORS.includes(policy.avatarColorFor("user-a")));
  assert.equal(policy.firstCharacter("🀄玩家"), "🀄");
  assert.equal(policy.avatarText("王小明"), "王小");
  assert.equal(policy.avatarText("🀄玩家"), "🀄玩");
});

test("three hour inactivity uses the last score time", () => {
  const room = { status: "active", createdAt: "2026-07-23T00:00:00.000Z", lastScoreAt: "2026-07-23T01:00:00.000Z" };
  assert.equal(policy.isInactive(room, Date.parse("2026-07-23T03:59:59.999Z")), false);
  assert.equal(policy.isInactive(room, Date.parse("2026-07-23T04:00:00.000Z")), true);
});

test("settlement keeps table balance and minimizes player transfers", () => {
  const room = { id: "1", status: "active" };
  const members = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const transfers = [
    { status: "active", fromAccount: "member:a", toAccount: "member:b", amountCents: 1000 },
    { status: "active", fromAccount: "member:c", toAccount: "member:b", amountCents: 500 }
  ];
  const settlement = calc.buildSettlement(room, members, transfers);
  assert.deepEqual(settlement.playerNetCents, { a: -1000, b: 1500, c: -500 });
  assert.equal(settlement.minimizedTransfers.length, 2);
  assert.equal(settlement.canClose, true);
});

test("incremental settlement snapshot matches a full rebuild for 2000 transfers", () => {
  const members = Array.from({ length: 8 }, (_, index) => ({ id: "member-" + index }));
  const transfers = Array.from({ length: 2000 }, (_, index) => ({
    status: index % 17 === 0 ? "voided" : "active",
    fromAccount: "member:" + members[index % members.length].id,
    toAccount: index % 5 === 0 ? calc.TABLE_ACCOUNT : "member:" + members[(index + 3) % members.length].id,
    amountCents: (index % 23 + 1) * 100
  }));
  let snapshot = { playerNetCents: {}, tableBalanceCents: 0 };
  transfers.filter((transfer) => transfer.status === "active").forEach((transfer) => {
    snapshot = calc.applyTransferToBalances(snapshot.playerNetCents, snapshot.tableBalanceCents, transfer, 1);
  });
  const rebuilt = calc.calculateBalances(members, transfers);
  assert.deepEqual(snapshot, rebuilt);

  const room = {
    id: "large-room",
    status: "active",
    playerNetCents: snapshot.playerNetCents,
    tableBalanceCents: snapshot.tableBalanceCents,
    activeTransferCount: transfers.filter((transfer) => transfer.status === "active").length
  };
  const settlement = calc.buildSettlementFromSnapshot(room, members);
  assert.deepEqual(settlement.playerNetCents, rebuilt.playerNetCents);
  assert.equal(settlement.tableBalanceCents, rebuilt.tableBalanceCents);
  assert.equal(settlement.activeTransferCount, 1882);
});

test("reversing an active transfer restores an incremental snapshot", () => {
  const transfer = {
    fromAccount: "member:a",
    toAccount: calc.TABLE_ACCOUNT,
    amountCents: 2500
  };
  const applied = calc.applyTransferToBalances({}, 0, transfer, 1);
  const restored = calc.applyTransferToBalances(applied.playerNetCents, applied.tableBalanceCents, transfer, -1);
  assert.deepEqual(restored, { playerNetCents: { a: 0 }, tableBalanceCents: 0 });
  assert.equal(calc.isBalanced(applied.playerNetCents, applied.tableBalanceCents), true);
  assert.equal(calc.isBalanced({ a: -2500 }, 2499), false);
  assert.equal(calc.isBalanced({ a: 2500 }, -2500), true);
  assert.equal(calc.isValidLedgerState({ a: 2500 }, -2500), false);
  assert.equal(calc.isValidLedgerState({ a: -2500 }, 2500), true);
});

test("four players can score a complete game from buy-in through settlement", () => {
  const room = { id: "four-player-room", status: "active" };
  const members = ["a", "b", "c", "d"].map((id) => ({ id }));
  const transfers = [
    ...members.map((member) => ({
      status: "active",
      fromAccount: "member:" + member.id,
      toAccount: calc.TABLE_ACCOUNT,
      amountCents: 10000
    })),
    { status: "active", fromAccount: calc.TABLE_ACCOUNT, toAccount: "member:b", amountCents: 25000 },
    { status: "active", fromAccount: calc.TABLE_ACCOUNT, toAccount: "member:d", amountCents: 15000 },
    { status: "active", fromAccount: "member:a", toAccount: "member:c", amountCents: 1000 },
    { status: "active", fromAccount: "member:b", toAccount: "member:a", amountCents: 2000 },
    { status: "voided", fromAccount: "member:d", toAccount: "member:b", amountCents: 999999 }
  ];

  const settlement = calc.buildSettlement(room, members, transfers);

  assert.deepEqual(settlement.playerNetCents, { a: -9000, b: 13000, c: -9000, d: 5000 });
  assert.equal(settlement.tableBalanceCents, 0);
  assert.equal(settlement.activeTransferCount, 8);
  assert.equal(settlement.canClose, true);
  assert.deepEqual(settlement.minimizedTransfers, [
    { id: "settlement_0", fromMemberId: "a", toMemberId: "b", amountCents: 9000, status: "pending" },
    { id: "settlement_1", fromMemberId: "c", toMemberId: "b", amountCents: 4000, status: "pending" },
    { id: "settlement_2", fromMemberId: "c", toMemberId: "d", amountCents: 5000, status: "pending" }
  ]);
});

test("an undone correction can be applied again without corrupting balances", () => {
  const original = {
    fromAccount: "member:a",
    toAccount: "member:b",
    amountCents: 5000
  };
  const correction = {
    fromAccount: original.toAccount,
    toAccount: original.fromAccount,
    amountCents: original.amountCents
  };

  const afterOriginal = calc.applyTransferToBalances({}, 0, original, 1);
  const afterCorrection = calc.applyTransferToBalances(
    afterOriginal.playerNetCents,
    afterOriginal.tableBalanceCents,
    correction,
    1
  );
  const afterUndo = calc.applyTransferToBalances(
    afterCorrection.playerNetCents,
    afterCorrection.tableBalanceCents,
    correction,
    -1
  );
  const afterRetry = calc.applyTransferToBalances(
    afterUndo.playerNetCents,
    afterUndo.tableBalanceCents,
    correction,
    1
  );

  assert.deepEqual(afterOriginal, { playerNetCents: { a: -5000, b: 5000 }, tableBalanceCents: 0 });
  assert.deepEqual(afterCorrection, { playerNetCents: { a: 0, b: 0 }, tableBalanceCents: 0 });
  assert.deepEqual(afterUndo, afterOriginal);
  assert.deepEqual(afterRetry, afterCorrection);
});

test("room summaries batch room reads and query members only for the newest ten", async () => {
  const memberships = Array.from({ length: 14 }, (_, index) => ({
    id: "membership-" + index,
    roomId: "room-" + index,
    status: "active"
  }));
  let roomBatchReads = 0;
  let memberBatchReads = 0;
  let requestedMemberRoomIds = [];

  const result = await roomList.buildRoomSummaries({
    memberships,
    limit: 10,
    async loadRooms(roomIds) {
      roomBatchReads += 1;
      return roomIds.map((roomId) => {
        const index = Number(roomId.replace("room-", ""));
        return {
          id: roomId,
          status: index === 13 ? "active" : "closed",
          updatedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
          playerNetCents: { ["member-" + index]: 0 },
          tableBalanceCents: 0,
          activeTransferCount: 0
        };
      });
    },
    async loadMembers(roomIds) {
      memberBatchReads += 1;
      requestedMemberRoomIds = roomIds;
      return roomIds.map((roomId) => ({
        id: "member-" + roomId.replace("room-", ""),
        roomId
      }));
    },
    async ensureSnapshot(room) {
      return room;
    },
    publicRoom(room) {
      return room;
    },
    buildSettlement(room) {
      return { roomId: room.id };
    }
  });

  assert.equal(roomBatchReads, 1);
  assert.equal(memberBatchReads, 1);
  assert.equal(requestedMemberRoomIds.length, 10);
  assert.deepEqual(requestedMemberRoomIds.slice(0, 2), ["room-13", "room-12"]);
  assert.equal(result.summaries.length, 10);
  assert.equal(result.summaries[0].room.id, "room-13");
  assert.equal(result.summaries[0].currentMemberId, "membership-13");
  assert.equal(result.hasActiveRoom, true);
});
