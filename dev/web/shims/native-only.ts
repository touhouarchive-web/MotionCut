// A native-only package was imported in the browser, so its importer has no .web twin.
const message = 'A native-only module was imported in the web harness. Give its importer a .web.ts twin.';
throw new Error(message);
