const test = require("node:test");
const assert = require("node:assert/strict");

const storage = new Map();
global.wx = {
  getStorageSync(key) {
    return storage.get(key);
  },
  setStorageSync(key, value) {
    storage.set(key, value);
  },
  removeStorageSync(key) {
    storage.delete(key);
  },
  cloud: {
    async callFunction() {
      return { result: { success: true, data: {} } };
    }
  }
};

const store = require("../miniprogram/utils/store");

test("pending ledger request survives reload and only clears for the matching request", () => {
  storage.clear();
  const pending = {
    roomId: "room-1",
    signature: "pay|table|100|",
    requestId: "pay-stable-1",
    createdAt: Date.now()
  };
  store.savePendingRecord(pending);
  assert.deepEqual(store.pendingRecord("room-1"), pending);
  store.clearPendingRecord("another-request");
  assert.deepEqual(store.pendingRecord("room-1"), pending);
  store.clearPendingRecord("pay-stable-1");
  assert.equal(store.pendingRecord("room-1"), null);
});

test("expired pending ledger request is not reused", () => {
  storage.clear();
  store.savePendingRecord({
    roomId: "room-1",
    signature: "pay|table|100|",
    requestId: "pay-expired",
    createdAt: Date.now() - 25 * 60 * 60 * 1000
  });
  assert.equal(store.pendingRecord("room-1"), null);
});

test("ledger retry keeps the same request id", async () => {
  let attempts = 0;
  const requestIds = [];
  wx.cloud.callFunction = async ({ data }) => {
    attempts += 1;
    requestIds.push(data.data.requestId);
    if (attempts < 3) {
      return { result: { success: false, errorCode: "INTERNAL_ERROR", message: "retry" } };
    }
    return { result: { success: true, data: { id: "transfer-1" } } };
  };

  const result = await store.recordPayment("room-1", { amount: "1.00", requestId: "pay-stable-2" });
  assert.deepEqual(result, { id: "transfer-1" });
  assert.equal(attempts, 3);
  assert.deepEqual(requestIds, ["pay-stable-2", "pay-stable-2", "pay-stable-2"]);
});
