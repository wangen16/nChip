const APP_NAMESPACE = "chip";

const COLLECTIONS = Object.freeze({
  users: `${APP_NAMESPACE}_users`,
  rooms: `${APP_NAMESPACE}_rooms`,
  members: `${APP_NAMESPACE}_members`,
  transfers: `${APP_NAMESPACE}_transfers`,
  roomNicknames: `${APP_NAMESPACE}_roomNicknames`,
  adImpressions: `${APP_NAMESPACE}_adImpressions`,
  feedbacks: `${APP_NAMESPACE}_feedbacks`
});

const STORAGE_PATHS = Object.freeze({
  avatars: `${APP_NAMESPACE}/avatars`,
  feedback: `${APP_NAMESPACE}/feedback`,
  roomCodes: `${APP_NAMESPACE}/room-codes`
});

function collectionName(resourceName) {
  const name = COLLECTIONS[resourceName];
  if (!name) throw new Error(`Unknown collection resource: ${resourceName}`);
  return name;
}

module.exports = {
  APP_NAMESPACE,
  COLLECTIONS,
  STORAGE_PATHS,
  collectionName
};
