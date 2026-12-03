import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) blocked.addSubnet(network, bits);

export function publicHttps(value: string, base?: string): URL | null {
  const url = URL.parse(value, base);
  if (!url) return null;
  const host = url.hostname.replace(/\.$/u, "");
  return url.protocol === "https:" && !url.port && !url.username && !url.password &&
    host.includes(".") && !isIP(host) && !/\.(?:local|localhost|internal|test|invalid)$/i.test(host) ? url : null;
}

const byteLimit = 1024 * 1024;
type PageResponse = { html: string } | { location: string } | undefined;

/** Pin each connection to a public address and recheck any redirect before following it. */
export async function readPublicHtml(value: string): Promise<{ url: string; html: string } | undefined> {
  let url = publicHttps(value);
  try {
    for (let redirects = 0; url && redirects <= 2; redirects++) {
      const { hostname, pathname, search } = url;
      const addresses = await lookup(hostname, { family: 4, all: true });
      const peer = addresses.find(({ address }) => !blocked.check(address));
      if (!peer) return;
      const response = await new Promise<PageResponse>((resolve, reject) => {
        const req = request({
          hostname: peer.address, servername: hostname, path: pathname + search, agent: false,
          headers: { host: hostname, accept: "text/html", "accept-encoding": "identity" },
          signal: AbortSignal.timeout(6000),
        }, (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            resolve({ location: res.headers.location });
            res.destroy();
            return;
          }
          if (status !== 200 || !res.headers["content-type"]?.includes("text/html")) {
            resolve(undefined);
            res.destroy();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          const finish = () => resolve({ html: Buffer.concat(chunks).toString("utf8") });
          res.on("data", (chunk: Buffer) => {
            chunks.push(chunk.subarray(0, byteLimit - size));
            size += chunk.length;
            if (size >= byteLimit) { finish(); res.destroy(); }
          });
          res.on("end", finish);
          res.on("error", reject);
        });
        req.on("error", reject);
        req.end();
      });
      if (!response) return;
      if ("html" in response) return { url: url.href, html: response.html };
      url = publicHttps(response.location, url.href);
    }
  } catch { /* the public page can be unavailable or require sign-in */ }
}
