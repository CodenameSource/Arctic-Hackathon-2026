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

const pageLimit = 1024 * 1024;
const PICTURE_LIMIT = 2 * 1024 * 1024;
type Fetched = { url: string; body: Buffer; whole: boolean };
type PublicResponse = Omit<Fetched, "url"> | { location: string } | undefined;

export async function readPublicHtml(value: string): Promise<{ url: string; html: string } | undefined> {
  const page = await readPublic(value, "text/html", (type) => type.includes("text/html"), pageLimit);
  return page && { url: page.url, html: page.body.toString("utf8") };
}

/** Official notice HTML/XML only; retain the final URL and truncation status. */
export async function readPublicProcurementPage(value: string) {
  const page = await readPublic(value, "text/html, application/xml, text/xml, application/xhtml+xml",
    (type) => /^(?:text\/(?:html|xml)|application\/(?:xml|xhtml\+xml))\b/i.test(type), pageLimit + 1);
  if (!page) return undefined;
  const text = page.body.toString("utf8");
  const format: "html" | "xml" = /^\s*(?:<\?xml|<(?:[\w-]+:)?(?:ContractNotice|ContractAwardNotice)\b)/i.test(text) ? "xml" : "html";
  return { url: page.url, text, format, complete: page.whole };
}

/** Bound procurement archives and never pass through HTML or other executable content. */
export async function readPublicBuyerArchive(value: string) {
  const page = await readPublic(value, "application/zip, application/x-zip-compressed, application/octet-stream",
    (type) => /^application\/(?:zip|x-zip-compressed|octet-stream)\b/i.test(type), 8 * 1024 * 1024 + 1);
  return page?.whole && page.body[0] === 0x50 ? page.body : undefined;
}

export async function readPublicBuyerPdf(value: string) {
  const page = await readPublic(value, "application/pdf", (type) => /^application\/pdf\b/i.test(type), 2 * 1024 * 1024 + 1);
  return page?.whole && page.body.subarray(0,5).toString() === "%PDF-" ? page.body : undefined;
}

/** A PNG, JPEG or WebP image of up to 2 MB, or undefined. */
export async function readPublicImage(value: string): Promise<Buffer | undefined> {
  const image = await readPublic(value, "image/png, image/jpeg, image/webp",
    (type) => /^image\/(?:png|jpeg|webp)\b/i.test(type), PICTURE_LIMIT + 1);
  return image?.whole ? image.body : undefined;
}

/** Pin each connection to a public address and recheck any redirect before following it. A body over `limit` is cut there. */
async function readPublic(value: string, accept: string, wanted: (type: string) => boolean, limit: number): Promise<Fetched | undefined> {
  let url = publicHttps(value);
  try {
    for (let redirects = 0; url && redirects <= 2; redirects++) {
      const { hostname, pathname, search } = url;
      const addresses = await lookup(hostname, { family: 4, all: true });
      const peer = addresses.find(({ address }) => !blocked.check(address));
      if (!peer) return;
      const response = await new Promise<PublicResponse>((resolve, reject) => {
        const req = request({
          hostname: peer.address, servername: hostname, path: pathname + search, agent: false,
          headers: { host: hostname, accept, "accept-encoding": "identity" },
          signal: AbortSignal.timeout(6000),
        }, (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            resolve({ location: res.headers.location });
            res.destroy();
            return;
          }
          if (status !== 200 || !wanted(res.headers["content-type"] ?? "")) {
            resolve(undefined);
            res.destroy();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          const finish = () => resolve({ body: Buffer.concat(chunks), whole: size < limit });
          res.on("data", (chunk: Buffer) => {
            chunks.push(chunk.subarray(0, limit - size));
            size += chunk.length;
            if (size >= limit) { finish(); res.destroy(); }
          });
          res.on("end", finish);
          res.on("error", reject);
        });
        req.on("error", reject);
        req.end();
      });
      if (!response) return;
      if ("body" in response) return { url: url.href, ...response };
      url = publicHttps(response.location, url.href);
    }
  } catch { /* the public page can be unavailable or require sign-in */ }
}
