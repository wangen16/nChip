const test = require("node:test");
const assert = require("node:assert/strict");
const resources = require("../lib/resources");

test("maps every database resource into the chip namespace", () => {
  assert.deepEqual(resources.COLLECTIONS, {
    users: "chip_users",
    rooms: "chip_rooms",
    members: "chip_members",
    transfers: "chip_transfers",
    roomNicknames: "chip_roomNicknames",
    adImpressions: "chip_adImpressions",
    feedbacks: "chip_feedbacks"
  });
});

test("keeps cloud storage below the chip application root", () => {
  assert.deepEqual(resources.STORAGE_PATHS, {
    avatars: "chip/avatars",
    feedback: "chip/feedback",
    roomCodes: "chip/room-codes"
  });
});

test("rejects unknown collection resources", () => {
  assert.throws(() => resources.collectionName("otherApp"), /Unknown collection resource/);
});
