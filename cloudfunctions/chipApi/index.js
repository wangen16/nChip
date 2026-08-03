const cloud = require("wx-server-sdk");
const calc = require("./lib/calc");
const policy = require("./lib/policy");
const feedbackPolicy = require("./lib/feedback");
const roomList = require("./lib/room-list");
const resources = require("./lib/resources");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const command = db.command;
const PAGE_SIZE = 100;
const IN_QUERY_SIZE = 10;
const DEFAULT_LEDGER_PAGE_SIZE = 30;
const MAX_LEDGER_PAGE_SIZE = 50;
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

function withoutPrivateFields(document) {
  const { _id, openid, ...data } = document || {};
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
  if (cents <= 0) throw new BusinessError("INVALID_AMOUNT", "金额必须大于 0");
  return cents;
}

function settlementSnapshotUpdate(room, transfer, direction) {
  const balances = calc.applyTransferToBalances(
    room.playerNetCents,
    room.tableBalanceCents,
    transfer,
    direction
  );
  return {
    playerNetCents: balances.playerNetCents,
    tableBalanceCents: balances.tableBalanceCents,
    activeTransferCount: Math.max(0, Number(room.activeTransferCount || 0) + (direction === -1 ? -1 : 1))
  };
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

function encodeTransferCursor(transfer) {
  return transfer ? String(transfer.createdAt || "") : "";
}

async function queryTransfers(roomIdValue, limit, before) {
  const where = { roomId: roomIdValue };
  if (before) where.createdAt = command.lt(before);
  const result = await collection(db, "transfers")
    .where(where)
    .orderBy("createdAt", "desc")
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
  await collection(db, "rooms").where({ _id: roomIdValue, status: "active" }).update({
    data: { status: "expired", endedAt, endReason: "inactivity_timeout", updatedAt: endedAt }
  });
  return (await getDocument("rooms", roomIdValue)) || { ...room, status: "expired", endedAt, endReason: "inactivity_timeout" };
}

async function loadFreshRooms(roomIds) {
  const rooms = await getAllByValues("rooms", "_id", roomIds);
  const expiredRooms = rooms.filter((room) => policy.isInactive(room));
  if (!expiredRooms.length) return rooms;
  const endedAt = isoNow();
  await Promise.all(expiredRooms.map((room) => collection(db, "rooms")
    .where({ _id: room.id, status: "active" })
    .update({
      data: { status: "expired", endedAt, endReason: "inactivity_timeout", updatedAt: endedAt }
    })));
  const expiredIds = new Set(expiredRooms.map((room) => room.id));
  return rooms.map((room) => expiredIds.has(room.id)
    ? { ...room, status: "expired", endedAt, endReason: "inactivity_timeout", updatedAt: endedAt }
    : room);
}

async function expireInactiveRooms() {
  let count = 0;
  while (true) {
    const cutoff = new Date(Date.now() - policy.INACTIVITY_MS).toISOString();
    const page = await collection(db, "rooms").where({ status: "active", lastScoreAt: command.lte(cutoff) }).limit(PAGE_SIZE).get();
    if (!page.data.length) break;
    const endedAt = isoNow();
    await Promise.all(page.data.map((room) => collection(db, "rooms").where({ _id: room._id, status: "active" }).update({
      data: { status: "expired", endedAt, endReason: "inactivity_timeout", updatedAt: endedAt }
    })));
    count += page.data.length;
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
  return { ...withoutPrivateFields(user), nickname, avatarUrl, updatedAt, avatarText: policy.firstCharacter(nickname) };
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
        updatedAt: joinedAt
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
  const transfers = await getAll("transfers", { roomId: room.id });
  const settlement = calc.buildSettlement(room, members, transfers);
  const snapshot = {
    playerNetCents: settlement.playerNetCents,
    tableBalanceCents: settlement.tableBalanceCents,
    activeTransferCount: settlement.activeTransferCount
  };
  await collection(db, "rooms").doc(room.id).update({ data: snapshot });
  return { ...room, ...snapshot };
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
  const { room, members, currentMember } = await roomContext(openid, roomIdValue);
  const recentLimit = data.recentLimit === 0 ? 0 : Math.max(0, Math.min(10, Number(data.recentLimit) || 5));
  const transfers = recentLimit ? await queryTransfers(roomIdValue, recentLimit) : [];
  return {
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
  const transfers = await queryTransfers(roomIdValue, limit + 1, String(data.cursor || ""));
  const hasMore = transfers.length > limit;
  const items = transfers.slice(0, limit);
  return {
    items: items.map(withoutPrivateFields),
    nextCursor: hasMore ? encodeTransferCursor(items[items.length - 1]) : "",
    hasMore
  };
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
    user: { ...withoutPrivateFields(user), avatarText: policy.firstCharacter(user.nickname) },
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
  if (data.toMemberId && (!targetMember || targetMember.roomId !== roomIdValue)) throw new BusinessError("INVALID_TARGET", "收款人不在房间内");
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
  return db.runTransaction(async (transaction) => {
    const duplicate = await transactionGet(transaction, "transfers", id);
    if (duplicate) return duplicate;
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const snapshot = settlementSnapshotUpdate(room, transfer, 1);
    await collection(transaction, "transfers").doc(id).set({ data: storageData(transfer) });
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: { lastScoreAt: createdAt, updatedAt: createdAt, ...snapshot }
    });
    return transfer;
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
  return db.runTransaction(async (transaction) => {
    const duplicate = await transactionGet(transaction, "transfers", id);
    if (duplicate) return duplicate;
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const balance = Number(room.tableBalanceCents || 0);
    const amountCents = data.mode === "all" ? balance : toCents(data.amount);
    if (amountCents <= 0 || amountCents > balance) throw new BusinessError("TABLE_BALANCE_LOW", "桌上筹码不足");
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
      createdAt
    };
    const snapshot = settlementSnapshotUpdate(room, transfer, 1);
    await collection(transaction, "transfers").doc(id).set({ data: storageData(transfer) });
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: { lastScoreAt: createdAt, updatedAt: createdAt, ...snapshot }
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
  return db.runTransaction(async (transaction) => {
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const latest = await transactionGet(transaction, "transfers", transfer._id);
    if (!latest || latest.status !== "active" || Date.now() - new Date(latest.createdAt).getTime() > 5000) {
      throw new BusinessError("UNDO_WINDOW_CLOSED", "没有可撤销的最近记录");
    }
    const snapshot = settlementSnapshotUpdate(room, latest, -1);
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
      data: { ...snapshot, updatedAt: voidedAt }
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
  return db.runTransaction(async (transaction) => {
    const duplicate = await transactionGet(transaction, "transfers", id);
    if (duplicate && duplicate.status === "active") return duplicate;
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    const activeTransfer = duplicate
      ? { ...duplicate, status: "active", createdAt, voidedAt: undefined }
      : transfer;
    const snapshot = settlementSnapshotUpdate(room, activeTransfer, 1);
    if (duplicate) {
      await collection(transaction, "transfers").doc(id).update({
        data: { status: "active", createdAt, voidedAt: command.remove() }
      });
    } else {
      await collection(transaction, "transfers").doc(id).set({ data: storageData(transfer) });
    }
    await collection(transaction, "transfers").doc(original._id).update({ data: { reversedByTransferId: id } });
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: { lastScoreAt: createdAt, updatedAt: createdAt, ...snapshot }
    });
    return activeTransfer;
  });
}

async function closeRoom(openid, data) {
  const roomIdValue = String(data.roomId || "");
  await ensureRoomFresh(roomIdValue);
  const actor = await assertMember(roomIdValue, openid);
  return db.runTransaction(async (transaction) => {
    const roomResult = await collection(transaction, "rooms").doc(roomIdValue).get();
    const room = roomResult && roomResult.data;
    assertActive(room);
    if (room.ownerMemberId !== actor.id) throw new BusinessError("OWNER_ONLY", "只有创建者可以结束房间");
    if (Number(room.tableBalanceCents || 0) !== 0) throw new BusinessError("TABLE_NOT_EMPTY", "请先收完桌上筹码");
    const endedAt = isoNow();
    await collection(transaction, "rooms").doc(roomIdValue).update({
      data: { status: "closed", endedAt, endReason: "owner_closed", updatedAt: endedAt }
    });
    return { ...room, status: "closed", endedAt, endReason: "owner_closed" };
  });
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
  listTransfers,
  recordPayment,
  collectTable,
  undoRecent,
  reverseTransfer,
  closeRoom,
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
