/** The native half of expo-media-library: grants access and keeps nothing. `__mcGalleryFull` makes saving fail. */
function save() {
  if ((globalThis as { __mcGalleryFull?: boolean }).__mcGalleryFull) throw new Error('No space left on device');
}
class Asset {
  static create = async () => {
    save();
    return new Asset();
  };
}
class Album {
  static create = async () => {
    save();
    return new Album();
  };
  static get = async () => null;
}
class Query {}

const granted = async () => ({ granted: true, status: 'granted', canAskAgain: true, expires: 'never' });

export default {
  Asset,
  Album,
  Query,
  getPermissionsAsync: granted,
  requestPermissionsAsync: granted,
  presentPermissionsPicker: async () => undefined,
  addListener: () => ({ remove: () => undefined }),
};
