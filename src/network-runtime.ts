import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";

function deny(): never {
  throw Object.assign(new Error("Network access is unavailable in this backend process."), { code: "NETWORK_DENIED" });
}

// Premiere uses a file exchange with CEP. STDIO and local files do not require
// sockets. These hooks guard JavaScript APIs, not native binaries or subprocesses.
net.Socket.prototype.connect = deny;
tls.connect = deny;
dgram.createSocket = deny;
for (const api of [dns, dns.promises]) {
  for (const key of ["lookup", "lookupService", "resolve", "reverse", ...Object.keys(api).filter(key => /^resolve[A-Z]/.test(key))]) {
    if (typeof Reflect.get(api, key) === "function") Reflect.set(api, key, deny);
  }
}
globalThis.fetch = async () => deny();
syncBuiltinESMExports();
