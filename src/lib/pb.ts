import PocketBase from 'pocketbase';

// Dev: Vite proxies /api to 127.0.0.1:8090. Prod: same-origin behind reverse proxy.
export const pb = new PocketBase(window.location.origin);

// Identical concurrent list calls (e.g. StrictMode double-mount) would otherwise
// cancel each other and surface as load errors.
pb.autoCancellation(false);
