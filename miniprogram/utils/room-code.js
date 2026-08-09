function decode(value) {
  try {
    return decodeURIComponent(String(value || ""));
  } catch (error) {
    return String(value || "");
  }
}

function roomCodeFromValue(value) {
  const normalized = decode(value).trim();
  if (/^\d{6}$/.test(normalized)) return normalized;
  const sceneMatch = normalized.match(/(?:^|[?&#])(?:scene=)?r(?:%3D|=)(\d{6})(?:$|[&#])/i);
  if (sceneMatch) return sceneMatch[1];
  const roomMatch = normalized.match(/(?:^|[?&#])roomCode=(\d{6})(?:$|[&#])/i);
  return roomMatch ? roomMatch[1] : "";
}

function roomCodeFromQuery(query) {
  const source = query || {};
  return roomCodeFromValue(source.roomCode) || roomCodeFromValue(source.scene);
}

function roomCodeFromScanResult(result) {
  const source = result || {};
  return [source.result, source.path, source.rawData]
    .map(roomCodeFromValue)
    .find(Boolean) || "";
}

module.exports = {
  roomCodeFromValue,
  roomCodeFromQuery,
  roomCodeFromScanResult
};
