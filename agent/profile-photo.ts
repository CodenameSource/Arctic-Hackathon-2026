/** Public LinkedIn profile metadata, when LinkedIn serves it without a sign-in. */
export function linkedinHeadshot(html: string): string | undefined {
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/\bproperty\s*=\s*["']og:image["']/i.test(tag[0])) continue;
    const value = tag[0].match(/\bcontent\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!value) continue;
    try {
      const photo = new URL((value[1] ?? value[2]).replace(/&amp;|&#38;|&#x26;/gi, "&"));
      if (photo.protocol === "https:" && photo.hostname === "media.licdn.com" &&
          !photo.port && !photo.username && !photo.password &&
          photo.pathname.startsWith("/dms/image/") && photo.pathname.includes("profile-displayphoto")) return photo.href;
    } catch { /* ignore malformed metadata */ }
  }
}

export async function publicLinkedinHeadshot(profile: string | null): Promise<string | undefined> {
  if (!profile) return;
  try {
    const url = new URL(profile);
    if (url.protocol !== "https:" || !/^(?:www\.|[a-z]{2}\.)?linkedin\.com$/.test(url.hostname)
        || url.port || url.username || url.password || !/^\/in\/[\w%-]+\/?$/.test(url.pathname)) return;
    url.search = "";
    url.hash = "";
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4500), headers: { accept: "text/html" } });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html") || !response.body) return;
    // Open Graph tags are in the document head. Avoid downloading an entire profile.
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    try {
      while (html.length < 65_536) {
        const { done, value } = await reader.read();
        if (done) break;
        html += decoder.decode(value, { stream: true });
        if (html.includes("</head>")) break;
      }
    } finally { await reader.cancel().catch(() => {}); }
    return linkedinHeadshot(html);
  } catch { /* gated, redirected, or temporarily unavailable: use a public first-party portrait if present */ }
}
