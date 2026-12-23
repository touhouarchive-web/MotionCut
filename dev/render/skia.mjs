// Stands in for '@shopify/react-native-skia' in the bundle: the same API object
// react-native-skia builds on the web, without React Native around it.
export const Skia = new Proxy({}, { get: (_, key) => globalThis.SkiaApi[key] });
