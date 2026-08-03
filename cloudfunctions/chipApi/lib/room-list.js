function roomSortTime(room) {
  return String(room && (room.updatedAt || room.createdAt) || "");
}

async function buildRoomSummaries(options) {
  const memberships = options.memberships || [];
  const limit = Math.max(0, Number(options.limit) || 10);
  const roomIds = Array.from(new Set(memberships.map((membership) => membership.roomId)));
  const rooms = await options.loadRooms(roomIds);
  const roomsById = new Map(rooms.map((room) => [room.id, room]));

  const candidates = memberships
    .map((membership) => {
      const room = roomsById.get(membership.roomId);
      return room ? { membership, room } : null;
    })
    .filter(Boolean);

  candidates.sort((left, right) => roomSortTime(right.room).localeCompare(roomSortTime(left.room)));

  const recentCandidates = candidates.slice(0, limit);
  const members = await options.loadMembers(recentCandidates.map((candidate) => candidate.room.id));
  const membersByRoom = new Map();
  members.forEach((member) => {
    if (!membersByRoom.has(member.roomId)) membersByRoom.set(member.roomId, []);
    membersByRoom.get(member.roomId).push(member);
  });

  const summaries = await Promise.all(recentCandidates.map(async (candidate) => {
    const roomMembers = membersByRoom.get(candidate.room.id) || [];
    const room = await options.ensureSnapshot(candidate.room, roomMembers);
    return {
      room: options.publicRoom(room),
      currentMemberId: candidate.membership.id,
      settlement: options.buildSettlement(room, roomMembers)
    };
  }));

  return {
    summaries,
    hasActiveRoom: candidates.some((candidate) => candidate.room.status === "active"),
    candidateCount: candidates.length
  };
}

module.exports = {
  buildRoomSummaries,
  roomSortTime
};
