const test = require("node:test");
const assert = require("node:assert/strict");
const feedback = require("../lib/feedback");

function valid(overrides) {
  return {
    requestId: "feedback_12345678",
    category: "bug",
    content: "进入房间后一直显示加载失败，请帮忙看看。",
    imageFileIds: [],
    context: { sourcePage: "pages/room/room", roomId: "123456" },
    ...overrides
  };
}

test("normalizes a valid feedback payload and whitelists context", () => {
  const value = feedback.normalizeFeedback(valid({
    context: { sourcePage: "pages/room/room", roomId: "123456", ignored: "secret" }
  }));
  assert.equal(value.category, "bug");
  assert.equal(value.context.roomId, "123456");
  assert.equal(value.context.ignored, undefined);
});

test("rejects feedback descriptions outside 10 to 500 characters", () => {
  assert.throws(() => feedback.normalizeFeedback(valid({ content: "太短了" })), { code: "FEEDBACK_TOO_SHORT" });
  assert.throws(() => feedback.normalizeFeedback(valid({ content: "问".repeat(501) })), { code: "FEEDBACK_TOO_LONG" });
});

test("rejects unsupported categories and more than three screenshots", () => {
  assert.throws(() => feedback.normalizeFeedback(valid({ category: "unknown" })), { code: "INVALID_FEEDBACK_CATEGORY" });
  assert.throws(() => feedback.normalizeFeedback(valid({ imageFileIds: ["a", "b", "c", "d"] })), { code: "INVALID_FEEDBACK_IMAGES" });
});

test("accepts only feedback cloud-storage image IDs", () => {
  const imageFileIds = ["cloud://env-id/chip/feedback/request_1/0.jpg"];
  assert.deepEqual(feedback.normalizeFeedback(valid({ imageFileIds })).imageFileIds, imageFileIds);
  assert.throws(() => feedback.normalizeFeedback(valid({
    imageFileIds: ["cloud://env-id/feedback/request_1/0.jpg"]
  })), {
    code: "INVALID_FEEDBACK_IMAGE"
  });
  assert.throws(() => feedback.normalizeFeedback(valid({ imageFileIds: ["https://example.com/a.jpg"] })), {
    code: "INVALID_FEEDBACK_IMAGE"
  });
});

test("uses a stable document ID for idempotent retries", () => {
  const first = feedback.feedbackId("openid-a", "feedback_12345678");
  const retry = feedback.feedbackId("openid-a", "feedback_12345678");
  assert.equal(first, retry);
  assert.notEqual(first, feedback.feedbackId("openid-a", "feedback_87654321"));
});
