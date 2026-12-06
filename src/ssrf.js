import dns from 'node:dns/promises';
import net from 'node:net';

const USER_AGENT =
    'Mozilla/5.0 (compatible; B2BContactTechEnricher/1.0; +https://apify.com/pabloian92/b2b-contact-tech-enricher)';

export function isPrivateIp(ip) {
    if (!ip || typeof ip !== 'string') return true;
    const lower = ip.toLowerCase().trim();

    if (lower.startsWith('::ffff:')) {
        return isPrivateIp(lower.slice(7));
    }

    if (net.isIPv4(lower)) {
        const parts = lower.split('.').map(Number);
        if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
        const [a, b] = parts;
        if (a === 0) return true;                          // 0.0.0.0/8
        if (a === 10) return true;                         // 10.0.0.0/8
        if (a === 127) return true;                        // 127.0.0.0/8 loopback
        if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
        if (a === 169 && b === 254) return true;           // 169.254.0.0/16 link-local / cloud metadata
        if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12
        if (a === 192 && b === 168) return true;           // 192.168.0.0/16
        if (a === 192 && b === 0) return true;             // 192.0.0.0/16 IETF / TEST-NET-1
        if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
        if (a >= 224) return true;                         // multicast & reserved
        return false;
    }

    if (net.isIPv6(lower)) {
        if (lower === '::' || lower === '::1') return true;
        const firstHextet = lower.split(':')[0] || '0';
        const val = parseInt(firstHextet, 16);
        if (Number.isNaN(val)) return true;
        if ((val & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
        if ((val & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
        if ((val & 0xff00) === 0xff00) return true; // ff00::/8 multicast
        return false;
    }

    return true;
}

export function normalizeDomainInput(raw) {
    if (!raw || typeof raw !== 'string') return null;
    let s = raw.trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) {
        s = `https://${s}`;
    }
    let parsed;
    try {
        parsed = new URL(s);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
        return null;
    }
    if (!hostname.includes('.') && !net.isIP(hostname)) return null;
    return {
        url: parsed.href,
        origin: parsed.origin,
        hostname,
        domain: hostname.replace(/^www\./, ''),
    };
}

export async function assertPublicHost(hostname) {
    if (!hostname) throw new Error('SSRF_BLOCKED: empty hostname');
    if (net.isIP(hostname)) {
        if (isPrivateIp(hostname)) {
            throw new Error(`SSRF_BLOCKED: private IP ${hostname}`);
        }
        return [hostname];
    }
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) {
        throw new Error(`DNS_FAIL: no records for ${hostname}`);
    }
    for (const rec of records) {
        if (isPrivateIp(rec.address)) {
            throw new Error(`SSRF_BLOCKED: ${hostname} resolves to private IP ${rec.address}`);
        }
    }
    return records.map((r) => r.address);
}

export function parseRobotsTxt(robotsText) {
    const disallowed = [];
    if (!robotsText) return disallowed;
    let inStarBlock = false;
    for (const rawLine of robotsText.split(/\r?\n/)) {
        const line = rawLine.split('#')[0].trim();
        if (!line) continue;
        const lower = line.toLowerCase();
        if (lower.startsWith('user-agent:')) {
            const ua = line.slice(11).trim();
            inStarBlock = ua === '*';
        } else if (inStarBlock && lower.startsWith('disallow:')) {
            const path = line.slice(9).trim();
            if (path) disallowed.push(path);
        }
    }
    return disallowed;
}

export function isPathAllowedByRobots(pathname, disallowedPaths) {
    if (!disallowedPaths || disallowedPaths.length === 0) return true;
    for (const rule of disallowedPaths) {
        if (rule === '/') return false;
        if (pathname.startsWith(rule)) return false;
    }
    return true;
}

async function readBodyLimited(response, maxBytes) {
    const reader = response.body?.getReader();
    if (!reader) return '';
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
                const slice = value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes)));
                if (slice.byteLength > 0) chunks.push(slice);
                await reader.cancel();
                break;
            }
            chunks.push(value);
        }
    } catch {
        // Return whatever was read cleanly before truncation/abort
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

export async function safeFetch(url, options = {}) {
    const {
        timeoutMs = 10000,
        maxRedirects = 3,
        maxBytes = 2 * 1024 * 1024,
        maxRetries = 2,
        accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    } = options;

    let currentUrl = url;

    for (let redirectHop = 0; redirectHop <= maxRedirects; redirectHop += 1) {
        const parsed = new URL(currentUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new Error(`SSRF_BLOCKED: disallowed protocol ${parsed.protocol}`);
        }
        await assertPublicHost(parsed.hostname);

        let lastErr;
        for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const res = await fetch(currentUrl, {
                    method: 'GET',
                    redirect: 'manual',
                    signal: controller.signal,
                    headers: {
                        'user-agent': USER_AGENT,
                        accept,
                        'accept-language': 'en-US,en;q=0.9',
                    },
                });
                clearTimeout(timer);

                if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
                    const nextUrl = new URL(res.headers.get('location'), currentUrl).href;
                    await res.body?.cancel?.();
                    currentUrl = nextUrl;
                    lastErr = null;
                    break;
                }

                if ((res.status === 429 || res.status === 503 || res.status === 502) && attempt < maxRetries) {
                    const retryAfter = Number(res.headers.get('retry-after'));
                    const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
                        ? Math.min(retryAfter * 1000, 5000)
                        : 700 * (attempt + 1) + Math.floor(Math.random() * 400);
                    await res.body?.cancel?.();
                    await new Promise((r) => setTimeout(r, delayMs));
                    continue;
                }

                const contentType = (res.headers.get('content-type') || '').toLowerCase();
                const headersObj = {};
                res.headers.forEach((v, k) => {
                    headersObj[k.toLowerCase()] = v;
                });

                const body = await readBodyLimited(res, maxBytes);
                return {
                    ok: res.ok,
                    status: res.status,
                    finalUrl: currentUrl,
                    contentType,
                    headers: headersObj,
                    body,
                };
            } catch (err) {
                clearTimeout(timer);
                lastErr = err;
                if (attempt < maxRetries) {
                    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
                }
            }
        }

        if (lastErr) throw lastErr;
    }

    throw new Error(`REDIRECT_LIMIT: exceeded ${maxRedirects} hops for ${url}`);
}
