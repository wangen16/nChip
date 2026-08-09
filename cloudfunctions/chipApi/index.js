const cloud = require("wx-server-sdk");
const calc = require("./lib/calc");
const policy = require("./lib/policy");
const feedbackPolicy = require("./lib/feedback");
const roomList = require("./lib/room-list");
const resources = require("./lib/resources");
const ledger = require("./lib/ledger");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const command = db.command;
const PAGE_SIZE = 100;
const IN_QUERY_SIZE = 10;
const DEFAULT_LEDGER_PAGE_SIZE = 30;
const MAX_LEDGER_PAGE_SIZE = 50;
const MAX_AMOUNT_CENTS = 10000000000;
const TRANSACTION_RETRY_DELAYS_MS = [0, 80, 200, 500, 1000];
let collectionsReady;

class BusinessError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isoNow() {
  return new Date().toISOString();
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function runLedgerTransaction(callback) {
  let lastError;
  for (let attempt = 0; attempt < TRANSACTION_RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt) {
      const jitter = Math.floor(Math.random() * 60);
      await delay(TRANSACTION_RETRY_DELAYS_MS[attempt] + jitter);
    }
    try {
      return await db.runTransaction(callback);
    } catch (error) {
      if (error instanceof BusinessError) throw error;
      lastError = error;
      console.warn("ledger transaction retry", {
        attempt: attempt + 1,
        errCode: error && error.errCode,
        message: String(error && (error.errMsg || error.message) || "")
      });
    }
  }
  throw lastError;
}

function ensureCollections() {
  if (!collectionsReady) {
    collectionsReady = Promise.all(Object.values(resources.COLLECTIONS).map(async (name) => {
      try {
        await db.createCollection(name);
      } catch (error) {
        const message = String(error && (error.errMsg || error.message) || "");
        if (!/exist|already/i.test(message)) throw error;
      }
    }));
  }
  return collectionsReady;
}

function collection(database, resourceName) {
  return database.collection(resources.collectionName(resourceName));
}

function storageData(document) {
  const { _id, ...data } = document;
  return data;
}

function isValidLedgerState(playerNetCents, tableBalanceCents) {
  if (typeof calc.isValidLedgerState === "function") {
    return calc.isValidLedgerState(playerNetCents, tableBalanceCents);
  }
  return Number.isSafeInteger(tableBalanceCents)
    && tableBalanceCents >= 0
    && calc.isBalanced(playerNetCents, tableBalanceCents);
}

function withoutPrivateFields(document) {
  const {
    _id,
    openid,
    joinQrCodeFileIdDevelop,
    joinQrCodeFileIdTrial,
    joinQrCodeFileIdRelease,
    ...data
  } = document || {};
  return data;
}

function memberId(roomId, openid) {
  return policy.hashId("member", roomId, openid);
}

function nicknameId(roomId, nickname) {
  return policy.hashId("nickname", roomId, policy.normalizeNickname(nickname));
}

function userId(openid) {
  return policy.hashId("user", openid);
}

function transferId(roomId, openid, requestId) {
  return policy.hashId("transfer", roomId, openid, requestId);
}

function toCents(value) {
  const normalized = String(value == null ? "" : value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) throw new BusinessError("INVALID_AMOUNT", "请输入正确金额");
  const cents = Math.round(Number(normalized) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new BusinessError("INVALID_AMOUNT", "金额必须大于 0");
  if (cents > MAX_AMOUNT_CENTS) throw new BusinessError("INVALID_AMOUNT", "单笔金额不能超过 1 亿元");
  return cents;
}

function settlementSnapshotUpdate(room, transfer, direction) {
  const balances = calc.applyTransferToBalances(
    room.playerNetCents,
    room.tableBalanceCents,
    transfer,
    direction
  );
  const snapshot = {
    playerNetCents: balances.playerNetCents,
    tableBalanceCents: balances.tableBalanceCents,
    activeTransferCount: Math.max(0, Number(room.activeTransferCount || 0) + (direction === -1 ? -1 : 1))
  };
  if (!calc.isBalanced(snapshot.playerNetCents, snapshot.tableBalanceCents)) {
    throw new BusinessError("LEDGER_OUT_OF_BALANCE", "账本校验未通过，请停止记账并联系管理员");
  }
  if (snapshot.tableBalanceCents < 0) {
    throw new BusinessError("TABLE_BALANCE_LOW", "这项操作会导致桌上筹码不足，请先检查或修正后续流水");
  }
  return snapshot;
}

function assertActive(room) {
  if (!room || room.status !== "active") throw new BusinessError("ROOM_READ_ONLY", "牌局已结束，账本仅供查看");
  if (policy.isInactive(room)) throw new BusinessError("ROOM_EXPIRED", "牌局已因 3 小时没有新记分而自动结束");
}

function isNotFoundError(error) {
  const message = String(error && (error.errMsg || error.message) || "");
  return error && (error.errCode === -502001 || /document.*(?:not exist|not found|does not exist)/i.test(message));
}

async function getDocument(collectionName, id) {
  try {
    const result = await collection(db, collectionName).doc(id).get();
    return result && result.data ? result.data : null;
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

async function transactionGet(transaction, collectionName, id) {
  try {
    const result = await collection(transaction, collectionName).doc(id).get();
    return result && result.data ? result.data : null;
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

async function getAll(collectionName, where, orderField) {
  const result = [];
  let offset = 0;
  while (true) {
    let query = collection(db, collectionName).where(where).skip(offset).limit(PAGE_SIZE);
    if (orderField) query = query.orderBy(orderField, "desc");
    const page = await query.get();
    result.push.apply(result, page.data);
    if (page.data.length < PAGE_SIZE) return result;
    offset += PAGE_SIZE;
  }
}

async function getAllByValues(collectionName, field, values) {
  const uniqueValues = Array.from(new Set(values.filter(Boolean)));
  const batches = [];
  for (let index = 0; index < uniqueValues.length; index += IN_QUERY_SIZE) {
    batches.push(uniqueValues.slice(index, index + IN_QUERY_SIZE));
  }
  const results = await Promise.all(batches.map((batch) => getAll(collectionName, {
    [field]: command.in(batch)
  })));
  return results.flat();
}

function transferPageSize(value) {
  const parsed = Math.floor(Number(value || DEFAULT_LEDGER_PAGE_SIZE));
  return Math.max(1, Math.min(MAX_LEDGER_PAGE_SIZE, Number.isFinite(parsed) ? parsed : DEFAULT_LEDGER_PAGE_SIZE));
}

async function queryTransfers(room, limit, cursorValue) {
  const roomIdValue = room.id;
  const cursor = ledger.decodeCursor(cursorValue);
  const useSequence = room.ledgerSequenceReady === true && (!cursor || cursor.mode === "sequence");
  if (useSequence) {
    const where = { roomId: roomIdValue };
    if (cursor && cursor.mode === "sequence") where.sequence = command.lt(cursor.sequence);
    const result = await collection(db, "transfers")
      .where(where)
      .orderBy("sequence", "desc")
      .limit(limit)
      .get();
    return result.data || [];
  }

  if (cursor && cursor.createdAt && cursor.id) {
    const boundary = await collection(db, "transfers")
      .where({ roomId: roomIdValue, createdAt: cursor.createdAt, _id: command.lt(cursor.id) })
      .orderBy("_id", "desc")
      .limit(limit)
      .get();
    const boundaryItems = boundary.data || [];
    if (boundaryItems.length >= limit) return boundaryItems;
    const older = await collection(db, "transfers")
      .where({ roomId: roomIdValue, createdAt: command.lt(cursor.createdAt) })
      .orderBy("createdAt", "desc")
      .orderBy("_id", "desc")
      .limit(limit - boundaryItems.length)
      .get();
    return boundaryItems.concat(older.data || []);
  }

  const where = { roomId: roomIdValue };
  if (cursor && cursor.createdAt) where.createdAt = command.lt(cursor.createdAt);
  const result = await collection(db, "transfers")
    .where(where)
    .orderBy("createdAt", "desc")
    .orderBy("_id", "desc")
    .limit(limit)
    .get();
  return result.data || [];
}

async function ensureUser(openid) {
  const id = userId(openid);
  let user = await getDocument("users", id);
  if (user) return user;
  const createdAt = isoNow();
  user = {
    _id: id,
    id,
    openid,
    nickname: "",
    avatarUrl: "",
    avatarColor: policy.avatarColorFor(openid),
    createdAt,
    updatedAt: createdAt
  };
  await collection(db, "users").doc(id).set({ data: storageData(user) });
  return (await getDocument("users", id)) || user;
}

async function ensureRoomFresh(roomIdValue) {
  const room = await getDocument("rooms", roomIdValue);
  if (!room || !policy.isInactive(room)) return room;
  const endedAt = isoNow();
  await collection(db, "rooms").where({
    _id: roomIdValue,
    status: "active",
    lastScoreAt: room.lastScoreAt
  }).update({
    data: {
      status: "expired",
      endedAt,
      endReason: "inactivity_timeout",
      updatedAt: endedAt,
      stateVersion: command.inc(1)
    }
  });
  return (await getDocument("rooms", roomIdValue)) || { ...room, status: "expired", endedAt, endReason: "inactivity_timeout" };
}

async function loadFreshRooms(roomIds) {
  const rooms = await getAllByValues("rooms", "_id", roomIds);
  const expiredRooms = rooms.filter((room) => policy.isInactive(room));
  if (!expiredRooms.length) return rooms;
  const endedAt = isoNow();
  await Promise.all(expiredRooms.map((room) => collection(db, "rooms")
    .where({ _id: room.id, status: "active", lastScoreAt: room.lastScoreAt })
    .update({
      data: {
        status: "expired",
        endedAt,
        endReason: "inactivity_timeout",
        updatedAt: endedAt,
        stateVersion: command.inc(1)
      }
    })));
  return getAllByValues("rooms", "_id", roomIds);
}

async function expireInactiveRooms() {
  let count = 0;
  while (true) {
    const cutoff = new Date(Date.now() - policy.INACTIVITY_MS).toISOString();
    const page = await collection(db, "rooms").where({ status: "active", lastScoreAt: command.lte(cutoff) }).limit(PAGE_SIZE).get();
    if (!page.data.length) break;
    const endedAt = isoNow();
    const updates = await Promise.all(page.data.map((room) => collection(db, "rooms").where({
      _id: room._id,
      status: "active",
      lastScoreAt: room.lastScoreAt
    }).update({
      data: {
        status: "expired",
        endedAt,
        endReason: "inactivity_timeout",
        updatedAt: endedAt,
        stateVersion: command.inc(1)
      }
    })));
    count += updates.reduce((total, result) => total + Number(result && result.stats && result.stats.updated || 0), 0);
    if (page.data.length < PAGE_SIZE) break;
  }
  return { expiredCount: count };
}

async function saveProfile(openid, data) {
  const nickname = policy.normalizeNickname(data.nickname);
  if (!nickname) throw new BusinessError("PROFILE_REQUIRED", "请填写昵称");
  const user = await ensureUser(openid);
  const updatedAt = isoNow();
  const avatarUrl = typeof data.avatarUrl === "string" ? data.avatarUrl : user.avatarUrl || "";
  if (avatarUrl && !/^cloud:\/\//.test(avatarUrl)) throw new BusinessError("INVALID_AVATAR", "头像文件无效，请重新选择");
  await collection(db, "users").doc(user._id).update({ data: { nickname, avatarUrl, updatedAt } });
  return { ...withoutPrivateFields(user), nickname, avatarUrl, updatedAt, avatarText: policy.avatarText(nickname) };
}

async function createRoom(openid, data) {
  const user = await ensureUser(openid);
  if (!user.nickname) throw new BusinessError("PROFILE_REQUIRED", "请先填写昵称");
  const name = String(data.name || "今晚牌局").trim().slice(0, 20) || "今晚牌局";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const roomCode = String(Math.floor(100000 + Math.random() * 900000));
    if (await getDocument("rooms", roomCode)) continue;
    const createdAt = isoNow();
    const ownerMemberId = memberId(roomCode, openid);
    const room = {
      _id: roomCode,
      id: roomCode,
      roomCode,
      name,
      ownerMemberId,
      status: "active",
      memberCount: 1,
      tableBalanceCents: 0,
      playerNetCents: { [ownerMemberId]: 0 },
      activeTransferCount: 0,
      stateVersion: 1,
      nextTransferSequence: 0,
      ledgerSequenceReady: true,
      createdAt,
      lastScoreAt: createdAt,
      updatedAt: createdAt,
      endedAt: "",
      endReason: ""
    };
    const member = {
      _id: ownerMemberId,
      id: ownerMemberId,
      roomId: roomCode,
      openid,
      nickname: user.nickname,
      avatarUrl: user.avatarUrl || "",
      avatarColor: user.avatarColor,
      status: "active",
      joinedAt: createdAt
    };
    try {
      await db.runTransaction(async (transaction) => {
        const existing = await transactionGet(transaction, "rooms", roomCode);
        if (existing) throw new BusinessError("ROOM_CODE_COLLISION", "房码冲突");
        await collection(transaction, "rooms").doc(roomCode).set({ data: storageData(room) });
        await collection(transaction, "members").doc(ownerMemberId).set({ data: storageData(member) });
        await collection(transaction, "roomNicknames").doc(nicknameId(roomCode, user.nickname)).set({
          data: { roomId: roomCode, nickname: user.nickname, memberId: ownerMemberId, createdAt }
        });
      });
      return { room: withoutPrivateFields(room), member: withoutPrivateFields(member) };
    } catch (error) {
      if (error.code !== "ROOM_CODE_COLLISION") throw error;
    }
  }
  throw new BusinessError("CREATE_ROOM_FAILED", "暂时无法生成房码，请稍后重试");
}

async function joinRoom(openid, data) {
  const roomIdValue = String(data.roomCode || "").trim();
  const user = await ensureUser(openid);
  if (!user.nickname) throw new BusinessError("PROFILE_REQUIRED", "请先填写昵称");
  const freshRoom = await ensureRoomFresh(roomIdValue);
  if (!freshRoom) throw new BusinessError("ROOM_NOT_FOUND", "没有找到这个房间");
  assertActive(freshRoom);
  const id = memberId(roomIdValue, openid);
  const existingMember = await getDocument("members", id);
  if (existingMember) return { room: withoutPrivateFields(freshRoom), member: withoutPrivateFields(existingMember) };
  const joinedAt = isoNow();
  const member = {
    _id: id,
    id,
    roomId: roomIdValue,
    openid,
    nickname: user.nickname,
    avatarUrl: user.avatarUrl || "",
    avatarColor: user.avatarColor,
    status: "active",
    joinedAt
  };
  await db.runTransaction(async (transaction) => {
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const currentMember = await transactionGet(transaction, "members", id);
    if (currentMember) return;
    if (Number(room.memberCount || 1) >= 12) throw new BusinessError("ROOM_FULL", "房间已满，最多 12 人");
    const reservationId = nicknameId(roomIdValue, user.nickname);
    const reservation = await transactionGet(transaction, "roomNicknames", reservationId);
    if (reservation && reservation.memberId !== id) {
      throw new BusinessError("NICKNAME_TAKEN", "该昵称已被本局其他玩家使用，请换一个昵称");
    }
    await collection(transaction, "members").doc(id).set({ data: storageData(member) });
    await collection(transaction, "roomNicknames").doc(reservationId).set({
      data: { roomId: roomIdValue, nickname: user.nickname, memberId: id, createdAt: joinedAt }
    });
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: {
        memberCount: Number(room.memberCount || 1) + 1,
        playerNetCents: { ...(room.playerNetCents || {}), [id]: 0 },
        updatedAt: joinedAt,
        stateVersion: ledger.roomStateVersion(room) + 1
      }
    });
  });
  return {
    room: withoutPrivateFields((await ensureRoomFresh(roomIdValue)) || freshRoom),
    member: withoutPrivateFields((await getDocument("members", id)) || member)
  };
}

function hasSettlementSnapshot(room) {
  return room && room.playerNetCents && typeof room.playerNetCents === "object" && Number.isFinite(Number(room.activeTransferCount));
}

async function ensureSettlementSnapshot(room, members) {
  if (hasSettlementSnapshot(room)) return room;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const expectedVersion = ledger.roomStateVersion(room);
    const transfers = await getAll("transfers", { roomId: room.id }, "_id");
    const settlement = calc.buildSettlement(room, members, transfers);
    if (!calc.isBalanced(settlement.playerNetCents, settlement.tableBalanceCents)) {
      throw new BusinessError("LEDGER_OUT_OF_BALANCE", "账本校验未通过，请停止记账并联系管理员");
    }
    const snapshot = {
      playerNetCents: settlement.playerNetCents,
      tableBalanceCents: settlement.tableBalanceCents,
      activeTransferCount: settlement.activeTransferCount
    };
    const result = await db.runTransaction(async (transaction) => {
      const latest = await transactionGet(transaction, "rooms", room.id);
      if (hasSettlementSnapshot(latest)) return latest;
      if (ledger.roomStateVersion(latest) !== expectedVersion) return null;
      const stateVersion = expectedVersion + 1;
      await collection(transaction, "rooms").doc(room.id).update({ data: { ...snapshot, stateVersion } });
      return { ...latest, ...snapshot, stateVersion };
    });
    if (result) return result;
    room = await getDocument("rooms", room.id);
  }
  throw new BusinessError("ROOM_BUSY", "房间账本正在更新，请稍后重试");
}

async function roomContext(openid, roomIdValue) {
  let room = await ensureRoomFresh(roomIdValue);
  if (!room) throw new BusinessError("ROOM_NOT_FOUND", "没有找到这个房间");
  const currentMember = await getDocument("members", memberId(roomIdValue, openid));
  if (!currentMember) throw new BusinessError("NOT_A_MEMBER", "请先加入该房间");
  const memberDocuments = await getAll("members", { roomId: roomIdValue });
  const members = memberDocuments.filter((item) => item.status === "active");
  room = await ensureSettlementSnapshot(room, members);
  return { room, members, currentMember };
}

async function getRoom(openid, data) {
  const roomIdValue = String(data.roomId || data.roomCode || "").trim();
  let room = await ensureRoomFresh(roomIdValue);
  if (!room) throw new BusinessError("ROOM_NOT_FOUND", "没有找到这个房间");
  const currentMember = await getDocument("members", memberId(roomIdValue, openid));
  if (!currentMember) throw new BusinessError("NOT_A_MEMBER", "请先加入该房间");
  const knownStateVersion = Number(data.knownStateVersion);
  if (data.knownStateVersion !== undefined
    && Number.isFinite(knownStateVersion)
    && knownStateVersion === ledger.roomStateVersion(room)
    && hasSettlementSnapshot(room)) {
    return { unchanged: true, stateVersion: ledger.roomStateVersion(room) };
  }
  const memberDocuments = await getAll("members", { roomId: roomIdValue });
  const members = memberDocuments.filter((item) => item.status === "active");
  room = await ensureSettlementSnapshot(room, members);
  const recentLimit = data.recentLimit === 0 ? 0 : Math.max(0, Math.min(10, Number(data.recentLimit) || 5));
  const transfers = recentLimit ? await queryTransfers(room, recentLimit) : [];
  return {
    unchanged: false,
    stateVersion: ledger.roomStateVersion(room),
    room: withoutPrivateFields(room),
    members: members.sort((a, b) => String(a.joinedAt).localeCompare(String(b.joinedAt))).map(withoutPrivateFields),
    transfers: transfers.map(withoutPrivateFields),
    settlement: calc.buildSettlementFromSnapshot(room, members),
    currentMemberId: currentMember.id
  };
}

async function listTransfers(openid, data) {
  const roomIdValue = String(data.roomId || "").trim();
  const room = await ensureRoomFresh(roomIdValue);
  if (!room) throw new BusinessError("ROOM_NOT_FOUND", "没有找到这个房间");
  const currentMember = await getDocument("members", memberId(roomIdValue, openid));
  if (!currentMember) throw new BusinessError("NOT_A_MEMBER", "请先加入该房间");
  const limit = transferPageSize(data.limit);
  const transfers = await queryTransfers(room, limit + 1, String(data.cursor || ""));
  const hasMore = transfers.length > limit;
  const items = transfers.slice(0, limit);
  return {
    items: items.map(withoutPrivateFields),
    nextCursor: hasMore ? ledger.encodeCursor(items[items.length - 1], room.ledgerSequenceReady === true) : "",
    hasMore
  };
}

async function getRoomQrCode(openid, data) {
  const roomIdValue = String(data.roomId || "").trim();
  const { room } = await roomContext(openid, roomIdValue);
  assertActive(room);
  const envVersion = ["develop", "trial", "release"].includes(data.envVersion) ? data.envVersion : "release";
  const fileIdField = "joinQrCodeFileId" + envVersion[0].toUpperCase() + envVersion.slice(1);
  if (room[fileIdField] && !data.force) {
    return { fileId: room[fileIdField], roomCode: room.roomCode };
  }

  const code = await cloud.openapi.wxacode.getUnlimited({
    scene: "r=" + room.roomCode,
    page: "pages/join-room/join-room",
    checkPath: false,
    envVersion,
    width: 430
  });
  if (!code || !code.buffer) throw new BusinessError("QR_CODE_FAILED", "房间二维码生成失败，请稍后重试");
  const uploaded = await cloud.uploadFile({
    cloudPath: resources.STORAGE_PATHS.roomCodes + "/" + envVersion + "/" + room.id + "_" + Date.now() + ".png",
    fileContent: code.buffer
  });
  if (!uploaded || !uploaded.fileID) throw new BusinessError("QR_CODE_FAILED", "房间二维码生成失败，请稍后重试");
  await collection(db, "rooms").doc(roomIdValue).update({
    data: { [fileIdField]: uploaded.fileID, updatedAt: isoNow() }
  });
  return { fileId: uploaded.fileID, roomCode: room.roomCode };
}

async function listRooms(openid) {
  const memberships = (await getAll("members", { openid }))
    .filter((item) => item.status === "active");
  return (await buildRoomSummaryBundle(memberships)).summaries;
}

async function buildRoomSummaryBundle(memberships) {
  const startedAt = Date.now();
  const result = await roomList.buildRoomSummaries({
    memberships,
    limit: 10,
    loadRooms: loadFreshRooms,
    loadMembers: async (roomIds) => {
      const memberDocuments = await getAllByValues("members", "roomId", roomIds);
      return memberDocuments.filter((item) => item.status === "active");
    },
    ensureSnapshot: ensureSettlementSnapshot,
    publicRoom: withoutPrivateFields,
    buildSettlement: calc.buildSettlementFromSnapshot
  });
  console.info("listRooms performance", {
    membershipCount: memberships.length,
    candidateCount: result.candidateCount,
    summaryCount: result.summaries.length,
    durationMs: Date.now() - startedAt
  });
  return result;
}

async function bootstrap(openid) {
  const day = policy.beijingDay();
  const membershipsPromise = getAll("members", { openid })
    .then((items) => items.filter((item) => item.status === "active"));
  const [user, memberships, impression] = await Promise.all([
    ensureUser(openid),
    membershipsPromise,
    getDocument("adImpressions", policy.hashId("ad", openid, day))
  ]);
  const roomBundle = await buildRoomSummaryBundle(memberships);
  return {
    user: { ...withoutPrivateFields(user), avatarText: policy.avatarText(user.nickname) },
    rooms: roomBundle.summaries,
    hasActiveRoom: roomBundle.hasActiveRoom,
    ad: { day, eligible: !roomBundle.hasActiveRoom && !impression }
  };
}

async function assertMember(roomIdValue, openid) {
  const member = await getDocument("members", memberId(roomIdValue, openid));
  if (!member) throw new BusinessError("NOT_A_MEMBER", "请重新加入房间");
  return member;
}

async function recordPayment(openid, data) {
  const roomIdValue = String(data.roomId || "");
  const context = await roomContext(openid, roomIdValue);
  const actor = context.currentMember;
  const amountCents = toCents(data.amount);
  const requestId = String(data.requestId || "").trim();
  if (!requestId) throw new BusinessError("REQUEST_ID_REQUIRED", "缺少请求编号");
  const toAccount = data.toMemberId ? "member:" + data.toMemberId : calc.TABLE_ACCOUNT;
  if (toAccount === "member:" + actor.id) throw new BusinessError("INVALID_TARGET", "不能付给自己");
  const targetMember = data.toMemberId ? await getDocument("members", data.toMemberId) : null;
  if (data.toMemberId && (!targetMember || targetMember.roomId !== roomIdValue || targetMember.status !== "active")) {
    throw new BusinessError("INVALID_TARGET", "收款人不在房间内");
  }
  const id = transferId(roomIdValue, openid, requestId);
  const createdAt = isoNow();
  const transfer = {
    _id: id,
    id,
    roomId: roomIdValue,
    fromAccount: "member:" + actor.id,
    toAccount,
    amountCents,
    createdByMemberId: actor.id,
    requestId,
    remark: String(data.remark || "").trim().slice(0, 40),
    status: "active",
    createdAt
  };
  return runLedgerTransaction(async (transaction) => {
    const duplicate = await transactionGet(transaction, "transfers", id);
    if (duplicate) return duplicate;
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const nextState = ledger.nextRoomState(room);
    const activeTransfer = { ...transfer, sequence: nextState.sequence };
    const snapshot = settlementSnapshotUpdate(room, activeTransfer, 1);
    await collection(transaction, "transfers").doc(id).set({ data: storageData(activeTransfer) });
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: {
        lastScoreAt: createdAt,
        updatedAt: createdAt,
        stateVersion: nextState.stateVersion,
        nextTransferSequence: nextState.sequence,
        ...snapshot
      }
    });
    return activeTransfer;
  });
}

async function collectTable(openid, data) {
  const roomIdValue = String(data.roomId || "");
  const context = await roomContext(openid, roomIdValue);
  const actor = context.currentMember;
  const requestId = String(data.requestId || "").trim();
  if (!requestId) throw new BusinessError("REQUEST_ID_REQUIRED", "缺少请求编号");
  const id = transferId(roomIdValue, openid, requestId);
  const createdAt = isoNow();
  return runLedgerTransaction(async (transaction) => {
    const duplicate = await transactionGet(transaction, "transfers", id);
    if (duplicate) return duplicate;
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const balance = Number(room.tableBalanceCents || 0);
    const amountCents = data.mode === "all" ? balance : toCents(data.amount);
    if (amountCents <= 0 || amountCents > balance) throw new BusinessError("TABLE_BALANCE_LOW", "桌上筹码不足");
    const nextState = ledger.nextRoomState(room);
    const transfer = {
      _id: id,
      id,
      roomId: roomIdValue,
      fromAccount: calc.TABLE_ACCOUNT,
      toAccount: "member:" + actor.id,
      amountCents,
      createdByMemberId: actor.id,
      requestId,
      remark: String(data.remark || "").trim().slice(0, 40),
      status: "active",
      createdAt,
      sequence: nextState.sequence
    };
    const snapshot = settlementSnapshotUpdate(room, transfer, 1);
    await collection(transaction, "transfers").doc(id).set({ data: storageData(transfer) });
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: {
        lastScoreAt: createdAt,
        updatedAt: createdAt,
        stateVersion: nextState.stateVersion,
        nextTransferSequence: nextState.sequence,
        ...snapshot
      }
    });
    return transfer;
  });
}

async function undoRecent(openid, data) {
  const roomIdValue = String(data.roomId || "");
  const context = await roomContext(openid, roomIdValue);
  const actor = context.currentMember;
  const recentResult = await collection(db, "transfers")
    .where({ roomId: roomIdValue, createdByMemberId: actor.id, status: "active" })
    .orderBy("createdAt", "desc")
    .limit(1)
    .get();
  const transfer = recentResult.data && recentResult.data[0];
  if (!transfer || Date.now() - new Date(transfer.createdAt).getTime() > 5000) throw new BusinessError("UNDO_WINDOW_CLOSED", "没有可撤销的最近记录");
  return runLedgerTransaction(async (transaction) => {
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const latest = await transactionGet(transaction, "transfers", transfer._id);
    if (!latest || latest.status !== "active" || Date.now() - new Date(latest.createdAt).getTime() > 5000) {
      throw new BusinessError("UNDO_WINDOW_CLOSED", "没有可撤销的最近记录");
    }
    const snapshot = settlementSnapshotUpdate(room, latest, -1);
    const stateVersion = ledger.roomStateVersion(room) + 1;
    const voidedAt = isoNow();
    await collection(transaction, "transfers").doc(transfer._id).update({ data: { status: "voided", voidedAt } });
    if (latest.reversesTransferId) {
      const original = await transactionGet(transaction, "transfers", latest.reversesTransferId);
      if (original && original.reversedByTransferId === latest.id) {
        await collection(transaction, "transfers").doc(original._id).update({
          data: { reversedByTransferId: command.remove() }
        });
      }
    }
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: { ...snapshot, updatedAt: voidedAt, stateVersion }
    });
    return { ...latest, status: "voided", voidedAt };
  });
}

async function reverseTransfer(openid, data) {
  const roomIdValue = String(data.roomId || "");
  const context = await roomContext(openid, roomIdValue);
  const actor = context.currentMember;
  const original = await getDocument("transfers", String(data.transferId || ""));
  if (!original || original.roomId !== roomIdValue || original.createdByMemberId !== actor.id || original.status !== "active") {
    throw new BusinessError("CANNOT_REVERSE", "只能修正自己创建的有效记录");
  }
  const requestId = "reverse_" + original.id;
  const id = transferId(roomIdValue, openid, requestId);
  const existing = await getDocument("transfers", id);
  if (existing && existing.status === "active") throw new BusinessError("ALREADY_REVERSED", "该记录已修正");
  const createdAt = isoNow();
  const transfer = {
    _id: id,
    id,
    roomId: roomIdValue,
    fromAccount: original.toAccount,
    toAccount: original.fromAccount,
    amountCents: original.amountCents,
    createdByMemberId: actor.id,
    requestId,
    remark: "修正上一笔",
    reversesTransferId: original.id,
    status: "active",
    createdAt
  };
  return runLedgerTransaction(async (transaction) => {
    const duplicate = await transactionGet(transaction, "transfers", id);
    if (duplicate && duplicate.status === "active") return duplicate;
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const latestOriginal = await transactionGet(transaction, "transfers", original._id);
    if (!latestOriginal
      || latestOriginal.status !== "active"
      || (latestOriginal.reversedByTransferId && latestOriginal.reversedByTransferId !== id)) {
      throw new BusinessError("CANNOT_REVERSE", "这笔记录已变化，请刷新流水后重试");
    }
    const nextState = ledger.nextRoomState(room);
    const activeTransfer = duplicate
      ? { ...duplicate, status: "active", createdAt, sequence: nextState.sequence, voidedAt: undefined }
      : {
        ...transfer,
        fromAccount: latestOriginal.toAccount,
        toAccount: latestOriginal.fromAccount,
        amountCents: latestOriginal.amountCents,
        sequence: nextState.sequence
      };
    const snapshot = settlementSnapshotUpdate(room, activeTransfer, 1);
    if (duplicate) {
      await collection(transaction, "transfers").doc(id).update({
        data: { status: "active", createdAt, sequence: nextState.sequence, voidedAt: command.remove() }
      });
    } else {
      await collection(transaction, "transfers").doc(id).set({ data: storageData(activeTransfer) });
    }
    await collection(transaction, "transfers").doc(latestOriginal._id).update({ data: { reversedByTransferId: id } });
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: {
        lastScoreAt: createdAt,
        updatedAt: createdAt,
        stateVersion: nextState.stateVersion,
        nextTransferSequence: nextState.sequence,
        ...snapshot
      }
    });
    return activeTransfer;
  });
}

async function closeRoom(openid, data) {
  const roomIdValue = String(data.roomId || "");
  let freshRoom = await ensureRoomFresh(roomIdValue);
  const actor = await assertMember(roomIdValue, openid);
  if (!freshRoom) throw new BusinessError("ROOM_NOT_FOUND", "没有找到这个房间");
  if (freshRoom.ownerMemberId !== actor.id) throw new BusinessError("OWNER_ONLY", "只有创建者可以结束房间");

  for (let attempt = 0; attempt < 3; attempt += 1) {
    assertActive(freshRoom);
    const auditedVersion = ledger.roomStateVersion(freshRoom);
    const [memberDocuments, transfers] = await Promise.all([
      getAll("members", { roomId: roomIdValue }),
      getAll("transfers", { roomId: roomIdValue }, "_id")
    ]);
    const members = memberDocuments.filter((item) => item.status === "active");
    const settlement = calc.buildSettlement(freshRoom, members, transfers);
    if (!isValidLedgerState(settlement.playerNetCents, settlement.tableBalanceCents)) {
      throw new BusinessError("LEDGER_OUT_OF_BALANCE", "账本校验未通过，房间未结束");
    }
    if (settlement.tableBalanceCents !== 0) throw new BusinessError("TABLE_NOT_EMPTY", "请先收完桌上筹码");
    const mismatchFound = !ledger.snapshotsEqual(freshRoom, settlement, members.map((member) => member.id));
    const endedAt = isoNow();
    const closed = await db.runTransaction(async (transaction) => {
      const latest = await transactionGet(transaction, "rooms", roomIdValue);
      assertActive(latest);
      if (latest.ownerMemberId !== actor.id) throw new BusinessError("OWNER_ONLY", "只有创建者可以结束房间");
      if (ledger.roomStateVersion(latest) !== auditedVersion) return null;
      const stateVersion = auditedVersion + 1;
      const update = {
        status: "closed",
        endedAt,
        endReason: "owner_closed",
        updatedAt: endedAt,
        stateVersion,
        playerNetCents: settlement.playerNetCents,
        tableBalanceCents: settlement.tableBalanceCents,
        activeTransferCount: settlement.activeTransferCount,
        lastReconciledVersion: auditedVersion,
        lastReconciledAt: endedAt,
        reconciliationMismatchFound: mismatchFound || Boolean(latest.reconciliationMismatchFound)
      };
      await collection(transaction, "rooms").doc(roomIdValue).update({ data: update });
      return { ...latest, ...update };
    });
    if (closed) return closed;
    freshRoom = await ensureRoomFresh(roomIdValue);
  }
  throw new BusinessError("ROOM_BUSY", "有人正在记账，请稍后再结束房间");
}

async function migrateRoomLedger(openid, data) {
  const roomIdValue = String(data.roomId || "").trim();
  const room = await ensureRoomFresh(roomIdValue);
  if (!room) throw new BusinessError("ROOM_NOT_FOUND", "没有找到这个房间");
  const actor = await assertMember(roomIdValue, openid);
  if (room.ownerMemberId !== actor.id) throw new BusinessError("OWNER_ONLY", "只有创建者可以迁移账本");
  if (room.status === "active") throw new BusinessError("ROOM_STILL_ACTIVE", "进行中的房间使用兼容分页，结束后再迁移");
  const transfers = await getAll("transfers", { roomId: roomIdValue }, "_id");
  const sequences = transfers.map((transfer) => Number(transfer.sequence));
  const sequenceSet = new Set(sequences);
  const sequenceReady = room.ledgerSequenceReady === true
    && Number(room.nextTransferSequence || 0) === transfers.length
    && sequenceSet.size === transfers.length
    && sequences.every((sequence) => Number.isSafeInteger(sequence) && sequence >= 1 && sequence <= transfers.length);
  if (sequenceReady) {
    return { roomId: roomIdValue, transferCount: transfers.length, alreadyReady: true };
  }

  transfers.sort((left, right) => {
    const timeOrder = String(left.createdAt || "").localeCompare(String(right.createdAt || ""));
    return timeOrder || String(left._id || left.id).localeCompare(String(right._id || right.id));
  });
  for (let index = 0; index < transfers.length; index += 20) {
    const batch = transfers.slice(index, index + 20);
    await Promise.all(batch.map((transfer, offset) => collection(db, "transfers").doc(transfer._id).update({
      data: { sequence: index + offset + 1 }
    })));
  }
  const migratedAt = isoNow();
  await collection(db, "rooms").doc(roomIdValue).update({
    data: {
      ledgerSequenceReady: true,
      nextTransferSequence: transfers.length,
      stateVersion: ledger.roomStateVersion(room) + 1,
      ledgerMigratedAt: migratedAt
    }
  });
  return { roomId: roomIdValue, transferCount: transfers.length, alreadyReady: false };
}

async function markSplashShown(openid, data) {
  const day = policy.beijingDay();
  if (data.day && data.day !== day) throw new BusinessError("AD_DAY_CHANGED", "日期已变化，请重新检查广告状态");
  const id = policy.hashId("ad", openid, day);
  const shownAt = isoNow();
  await collection(db, "adImpressions").doc(id).set({ data: { id, openid, day, shownAt } });
  return { day, shownAt };
}

async function submitFeedback(openid, data) {
  const normalized = feedbackPolicy.normalizeFeedback(data);
  const id = feedbackPolicy.feedbackId(openid, normalized.requestId);
  const duplicate = await getDocument("feedbacks", id);
  if (duplicate) return withoutPrivateFields(duplicate);

  const createdAt = isoNow();
  const feedback = {
    _id: id,
    id,
    userId: userId(openid),
    requestId: normalized.requestId,
    category: normalized.category,
    content: normalized.content,
    imageFileIds: normalized.imageFileIds,
    context: normalized.context,
    status: "new",
    createdAt,
    updatedAt: createdAt
  };
  await collection(db, "feedbacks").doc(id).set({ data: storageData(feedback) });
  return withoutPrivateFields(feedback);
}

const handlers = {
  bootstrap: (openid) => bootstrap(openid),
  initializeCollections: async () => {
    await ensureCollections();
    return { collectionCount: Object.keys(resources.COLLECTIONS).length };
  },
  saveProfile,
  createRoom,
  joinRoom,
  listRooms: (openid) => listRooms(openid),
  getRoom,
  getRoomQrCode,
  listTransfers,
  recordPayment,
  collectTable,
  undoRecent,
  reverseTransfer,
  closeRoom,
  migrateRoomLedger,
  markSplashShown,
  submitFeedback
};

exports.main = async (event) => {
  try {
    await ensureCollections();
    if (!event.type && (event.Type === "Timer" || event.TriggerName === "expireInactiveRooms")) {
      return { success: true, data: await expireInactiveRooms() };
    }
    if (event.type === "expireInactiveRooms") return { success: true, data: await expireInactiveRooms() };
    const handler = handlers[event.type];
    if (!handler) throw new BusinessError("UNKNOWN_ACTION", "未知操作");
    const wxContext = cloud.getWXContext();
    if (!wxContext.OPENID) throw new BusinessError("UNAUTHORIZED", "无法识别微信用户");
    const data = await handler(wxContext.OPENID, event.data || {});
    return { success: true, data };
  } catch (error) {
    console.error(event && event.type, error);
    return {
      success: false,
      errorCode: error.code || "INTERNAL_ERROR",
      message: error.code ? error.message : "服务暂时不可用，请稍后重试"
    };
  }
};
