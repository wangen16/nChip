const test = require("node:test");
const assert = require("node:assert/strict");
const roomCode = require("../../../miniprogram/utils/room-code");

test("reads room codes from input, launch scenes, links and scan paths", () => {
  assert.equal(roomCode.roomCodeFromValue("123456"), "123456");
  assert.equal(roomCode.roomCodeFromValue("r=234567"), "234567");
  assert.equal(roomCode.roomCodeFromValue("scene=r%3D345678"), "345678");
  assert.equal(roomCode.roomCodeFromValue("https://example.com/join?roomCode=456789"), "456789");
  assert.equal(roomCode.roomCodeFromQuery({ scene: "r%3D567890" }), "567890");
  assert.equal(roomCode.roomCodeFromScanResult({ path: "pages/join-room/join-room?scene=r%3D678901" }), "678901");
});

test("rejects unrelated and malformed QR code contents", () => {
  assert.equal(roomCode.roomCodeFromValue("12345"), "");
  assert.equal(roomCode.roomCodeFromValue("https://example.com/123456"), "");
  assert.equal(roomCode.roomCodeFromScanResult({ result: "hello" }), "");
});
