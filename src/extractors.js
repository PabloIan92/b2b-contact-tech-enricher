import dns from 'node:dns/promises';
import * as cheerio from 'cheerio';

const ROLE_PREFIXES = new Set([
    'info', 'contact', 'hello', 'hi', 'hey', 'sales', 'support', 'help',
    'team', 'office', 'admin', 'billing', 'accounts', 'finance', 'hr',
    'jobs', 'careers', 'recruiting', 'press', 'media', 'pr', 'marketing',
    'partners', 'partnerships', 'business', 'enterprise', 'security',
    'privacy', 'legal', 'compliance', 'abuse', 'feedback', 'orders',
    'service', 'customerservice', 'inquiries', 'enquiries', 'general',
    'founders', 'studio', 'agency', 'demo', 'booking', 'bookings',
]);

const IGNORED_EMAIL_DOMAINS = new Set([
    'example.com', 'example.org', 'example.net', 'domain.com', 'email.com',
    'sentry.io', 'sentry-next.wixpress.com', 'wixpress.com', 'yourdomain.com',
    'company.com', 'test.com', 'placeholder.com', 'schema.org', 'w3.org',
]);

const ASSET_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|woff2?|ttf|eot|mp4|webm|pdf|zip)$/i;

const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,253}\.[a-zA-Z]{2,12}\b/g;
const OBFUSCATED_EMAIL_REGEX =
    /\b([a-zA-Z0-9._%+-]{1,64})\s*(?:\[at\]|\(at\)|\{at\})\s*([a-zA-Z0-9.-]{1,253})\s*(?:\[dot\]|\(dot\)|\{dot\}|\.)\s*([a-zA-Z]{2,12})\b/gi;

const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]\d{3,4}\b/g;

const CONTACT_PATH_HINTS = [
    /contact/i, /about/i, /company/i, /imprint/i, /impressum/i,
    /legal/i, /support/i, /team/i, /press/i, /privacy/i, /help/i,
];

const TECH_RULES = [
    // E-commerce & CMS
    { name: 'Shopify', category: 'E-commerce', match: ({ html, headers }) => /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i.test(html) || Boolean(headers['x-shopify-stage'] || headers['x-shopid']) },
    { name: 'WooCommerce', category: 'E-commerce', match: ({ html }) => /wp-content\/plugins\/woocommerce|wc-blocks-style|woocommerce_params|woocommerce-no-js/i.test(html) },
    { name: 'WordPress', category: 'CMS', match: ({ html, headers }) => /wp-content\/|wp-includes\/|<meta[^>]+generator[^>]+WordPress/i.test(html) || /wordpress/i.test(headers['x-powered-by'] || '') },
    { name: 'Webflow', category: 'CMS', match: ({ html }) => /webflow\.com|data-wf-site|w-webflow-badge/i.test(html) },
    { name: 'Wix', category: 'CMS', match: ({ html, headers }) => /wixstatic\.com|X-Wix-/i.test(html) || Boolean(headers['x-wix-request-id']) },
    { name: 'Squarespace', category: 'CMS', match: ({ html }) => /static1\.squarespace\.com|Squarespace\.Constants/i.test(html) },
    { name: 'Ghost', category: 'CMS', match: ({ html }) => /<meta[^>]+generator[^>]+Ghost/i.test(html) },
    { name: 'Magento', category: 'E-commerce', match: ({ html }) => /Mage\.Cookies|mage\/cookies|static\/version\d+\/frontend/i.test(html) },
    { name: 'BigCommerce', category: 'E-commerce', match: ({ html }) => /cdn\d+\.bigcommerce\.com|bigcommerce\.com\/s-/i.test(html) },
    { name: 'Framer', category: 'CMS', match: ({ html }) => /framerusercontent\.com|framer\.com\/m\//i.test(html) },
    // Frontend Frameworks
    { name: 'Next.js', category: 'Framework', match: ({ html, headers }) => /__NEXT_DATA__|_next\/static\//i.test(html) || /next\.js/i.test(headers['x-powered-by'] || '') },
    { name: 'Nuxt', category: 'Framework', match: ({ html }) => /__NUXT__|_nuxt\//i.test(html) },
    { name: 'Astro', category: 'Framework', match: ({ html }) => /astro-island|<meta[^>]+generator[^>]+Astro/i.test(html) },
    { name: 'React', category: 'Framework', match: ({ html }) => /data-reactroot|react-dom|__REACT_DEVTOOLS/i.test(html) },
    { name: 'Vue.js', category: 'Framework', match: ({ html }) => /data-v-[a-f0-9]{6,}|vue\.runtime/i.test(html) },
    { name: 'Tailwind CSS', category: 'Styling', match: ({ html }) => /tailwindcss|--tw-ring-inset|--tw-translate-x/i.test(html) },
    // Analytics & Attribution
    { name: 'Google Tag Manager', category: 'Analytics', match: ({ html }) => /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{5,}/i.test(html) },
    { name: 'Google Analytics 4', category: 'Analytics', match: ({ html }) => /googletagmanager\.com\/gtag\/js|G-[A-Z0-9]{8,}/i.test(html) },
    { name: 'Meta Pixel', category: 'Advertising', match: ({ html }) => /connect\.facebook\.net\/[^"']*fbevents\.js|fbq\(['"]init['"]/i.test(html) },
    { name: 'TikTok Pixel', category: 'Advertising', match: ({ html }) => /analytics\.tiktok\.com\/i18n\/pixel/i.test(html) },
    { name: 'LinkedIn Insight Tag', category: 'Advertising', match: ({ html }) => /snap\.licdn\.com\/li\.lms-analytics/i.test(html) },
    { name: 'Segment', category: 'Analytics', match: ({ html }) => /cdn\.segment\.com\/analytics\.js/i.test(html) },
    { name: 'PostHog', category: 'Analytics', match: ({ html }) => /app\.posthog\.com|us\.i\.posthog\.com|posthog-js/i.test(html) },
    { name: 'Hotjar', category: 'Analytics', match: ({ html }) => /static\.hotjar\.com|hjid/i.test(html) },
    { name: 'Mixpanel', category: 'Analytics', match: ({ html }) => /cdn\.mxpnl\.com|mixpanel\.init/i.test(html) },
    { name: 'Plausible', category: 'Analytics', match: ({ html }) => /plausible\.io\/js\//i.test(html) },
    // CRM, Marketing & Support
    { name: 'HubSpot', category: 'CRM & Marketing', match: ({ html }) => /js\.hs-scripts\.com|js\.hsforms\.net|js\.hscollectedforms\.net|hbspt\.forms\.create/i.test(html) },
    { name: 'Klaviyo', category: 'CRM & Marketing', match: ({ html }) => /static\.klaviyo\.com|klaviyo\.js/i.test(html) },
    { name: 'Mailchimp', category: 'CRM & Marketing', match: ({ html }) => /chimpstatic\.com|list-manage\.com/i.test(html) },
    { name: 'Intercom', category: 'Support & Chat', match: ({ html }) => /widget\.intercom\.io|intercomSettings/i.test(html) },
    { name: 'Zendesk', category: 'Support & Chat', match: ({ html }) => /static\.zdassets\.com|zendesk\.com\/embeddable/i.test(html) },
    { name: 'Crisp', category: 'Support & Chat', match: ({ html }) => /client\.crisp\.chat/i.test(html) },
    { name: 'Drift', category: 'Support & Chat', match: ({ html }) => /js\.driftt\.com/i.test(html) },
    { name: 'Gorgias', category: 'Support & Chat', match: ({ html }) => /config\.gorgias\.chat|gorgias\.io/i.test(html) },
    // Payments
    { name: 'Stripe', category: 'Payments', match: ({ html }) => /js\.stripe\.com|stripe\.com\/v3/i.test(html) },
    { name: 'PayPal', category: 'Payments', match: ({ html }) => /paypal\.com\/sdk\/js|paypalobjects\.com/i.test(html) },
    { name: 'Klarna', category: 'Payments', match: ({ html }) => /x\.klarnacdn\.net|klarna-payments/i.test(html) },
    // CDN & Hosting
    { name: 'Cloudflare', category: 'CDN & Hosting', match: ({ headers }) => /cloudflare/i.test(headers['server'] || '') || Boolean(headers['cf-ray']) },
    { name: 'Vercel', category: 'CDN & Hosting', match: ({ headers }) => /vercel/i.test(headers['server'] || '') || Boolean(headers['x-vercel-id']) },
    { name: 'Netlify', category: 'CDN & Hosting', match: ({ headers }) => /netlify/i.test(headers['server'] || '') || Boolean(headers['x-nf-request-id']) },
    { name: 'AWS CloudFront', category: 'CDN & Hosting', match: ({ headers }) => /cloudfront/i.test(headers['via'] || '') || Boolean(headers['x-amz-cf-id']) },
    { name: 'Fastly', category: 'CDN & Hosting', match: ({ headers }) => Boolean(headers['x-served-by'] && /cache-/i.test(headers['x-served-by'])) || /fastly/i.test(headers['via'] || '') },
];

export function classifyEmail(email, siteDomain) {
    const clean = email.trim().toLowerCase();
    if (!clean.includes('@')) return null;
    const [local, domain] = clean.split('@');
    if (!local || !domain || domain.length < 3) return null;
    if (ASSET_EXTENSIONS.test(clean)) return null;
    if (IGNORED_EMAIL_DOMAINS.has(domain)) return null;
    if (/^[0-9a-f]{24,}$/i.test(local)) return null; // tracking hashes

    const baseLocal = local.split('+')[0].replace(/[._-]/g, '');
    const isRole = ROLE_PREFIXES.has(local) || ROLE_PREFIXES.has(baseLocal);
    const matchesSiteDomain = Boolean(siteDomain && (domain === siteDomain || domain.endsWith(`.${siteDomain}`)));

    let confidence = 65;
    if (matchesSiteDomain) confidence += 20;
    if (isRole) confidence += 10;

    return {
        email: clean,
        type: isRole ? 'role_business' : 'named_or_other',
        matchesDomain: matchesSiteDomain,
        confidence: Math.min(99, confidence),
    };
}

export function normalizePhone(raw) {
    if (!raw) return null;
    const trimmed = raw.trim();
    const hasPlus = trimmed.startsWith('+');
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return null;
    // Reject obvious dates/years like 20240101 or repeated zeros
    if (/^(19|20)\d{6}$/.test(digits)) return null;
    if (/^(\d)\1{6,}$/.test(digits)) return null;
    return hasPlus ? `+${digits}` : digits;
}

export function extractSocialLinks($, baseUrl) {
    const socials = {};
    const patterns = [
        ['linkedin', /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/(company|in|school)\/[^/?#]+/i],
        ['twitter', /^https?:\/\/([a-z0-9-]+\.)?(twitter\.com|x\.com)\/[a-zA-Z0-9_]{1,30}\/?$/i],
        ['github', /^https?:\/\/([a-z0-9-]+\.)?github\.com\/[a-zA-Z0-9_-]{1,39}\/?$/i],
        ['instagram', /^https?:\/\/([a-z0-9-]+\.)?instagram\.com\/[a-zA-Z0-9._]{1,35}\/?$/i],
        ['facebook', /^https?:\/\/([a-z0-9-]+\.)?facebook\.com\/[a-zA-Z0-9._-]{2,60}\/?$/i],
        ['youtube', /^https?:\/\/([a-z0-9-]+\.)?youtube\.com\/(@[a-zA-Z0-9._-]+|channel\/[^/?#]+|c\/[^/?#]+)/i],
        ['tiktok', /^https?:\/\/([a-z0-9-]+\.)?tiktok\.com\/@[a-zA-Z0-9._-]+/i],
    ];
    const ignoreHandles = /\/(share|sharer|intent|home|login|signup|watch|hashtag|privacy|terms|p)\b/i;

    $('a[href]').each((_, el) => {
        const href = $(el).attr('href');
        if (!href) return;
        let abs;
        try {
            abs = new URL(href, baseUrl).href.split('?')[0].split('#')[0];
        } catch {
            return;
        }
        if (ignoreHandles.test(abs)) return;
        for (const [network, regex] of patterns) {
            if (!socials[network] && regex.test(abs)) {
                socials[network] = abs;
            }
        }
    });
    return socials;
}

export function extractJsonLdOrg($) {
    const out = {};
    $('script[type="application/ld+json"]').each((_, el) => {
        const text = $(el).text();
        if (!text) return;
        try {
            const parsed = JSON.parse(text);
            const items = Array.isArray(parsed)
                ? parsed
                : Array.isArray(parsed?.['@graph'])
                    ? parsed['@graph']
                    : [parsed];
            for (const item of items) {
                if (!item || typeof item !== 'object') continue;
                const typeStr = Array.isArray(item['@type']) ? item['@type'].join(',') : String(item['@type'] || '');
                if (/Organization|Corporation|LocalBusiness|Store|Company/i.test(typeStr)) {
                    if (!out.companyName && typeof item.name === 'string') out.companyName = item.name.trim();
                    if (!out.legalName && typeof item.legalName === 'string') out.legalName = item.legalName.trim();
                    if (!out.description && typeof item.description === 'string') out.description = item.description.trim().slice(0, 400);
                    if (!out.email && typeof item.email === 'string') out.email = item.email.replace(/^mailto:/i, '').trim();
                    if (!out.telephone && typeof item.telephone === 'string') out.telephone = item.telephone.trim();
                    if (item.address && typeof item.address === 'object' && !out.address) {
                        const a = item.address;
                        const parts = [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode, a.addressCountry]
                            .filter((x) => typeof x === 'string' && x.trim());
                        if (parts.length > 0) out.address = parts.join(', ');
                    }
                    if (Array.isArray(item.sameAs)) {
                        out.sameAs = item.sameAs.filter((u) => typeof u === 'string').slice(0, 10);
                    }
                }
            }
        } catch {
            // Ignore malformed JSON-LD blocks
        }
    });
    return out;
}

export function detectTechStack(html, headers = {}) {
    const detected = [];
    const seen = new Set();
    const ctx = { html: html || '', headers: headers || {} };
    for (const rule of TECH_RULES) {
        if (!seen.has(rule.name) && rule.match(ctx)) {
            seen.add(rule.name);
            detected.push({ name: rule.name, category: rule.category });
        }
    }
    return detected;
}

export function discoverContactPages($, baseUrl, siteHostname, maxLinks = 6) {
    const scored = [];
    const seen = new Set();
    const baseNormalized = baseUrl.replace(/\/+$/, '');

    $('a[href]').each((_, el) => {
        const href = $(el).attr('href');
        if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
            return;
        }
        let parsed;
        try {
            parsed = new URL(href, baseUrl);
        } catch {
            return;
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
        if (parsed.hostname.replace(/^www\./, '') !== siteHostname.replace(/^www\./, '')) return;
        if (ASSET_EXTENSIONS.test(parsed.pathname)) return;

        parsed.hash = '';
        parsed.search = '';
        const cleanUrl = parsed.href.replace(/\/+$/, '');
        if (cleanUrl === baseNormalized || seen.has(cleanUrl)) return;

        const pathAndText = `${parsed.pathname} ${$(el).text().trim()}`;
        let score = 0;
        if (/contact|get-in-touch|reach-us/i.test(pathAndText)) score += 10;
        else if (/imprint|impressum|legal/i.test(pathAndText)) score += 8;
        else if (/about|company|who-we-are/i.test(pathAndText)) score += 7;
        else if (/support|help|press|team/i.test(pathAndText)) score += 5;
        else if (CONTACT_PATH_HINTS.some((r) => r.test(parsed.pathname))) score += 4;

        if (score > 0 && parsed.pathname.split('/').length <= 4) {
            seen.add(cleanUrl);
            scored.push({ url: cleanUrl, score });
        }
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxLinks).map((x) => x.url);
}

export function extractPageData(html, pageUrl, siteDomain, headers = {}, options = {}) {
    const $ = cheerio.load(html || '');
    const emailsMap = new Map();
    const phonesSet = new Set();

    const addEmail = (raw, sourceMethod) => {
        const meta = classifyEmail(raw, siteDomain);
        if (!meta) return;
        if (options.roleBasedEmailsOnly && meta.type !== 'role_business') return;
        const existing = emailsMap.get(meta.email);
        const boost = sourceMethod === 'mailto' ? 10 : sourceMethod === 'json_ld' ? 8 : 0;
        const finalConf = Math.min(99, meta.confidence + boost);
        if (!existing || finalConf > existing.confidence) {
            emailsMap.set(meta.email, {
                ...meta,
                confidence: finalConf,
                sourceMethod,
                sourceUrl: pageUrl,
            });
        }
    };

    // 1. mailto: & tel: links
    $('a[href^="mailto:"]').each((_, el) => {
        const raw = ($(el).attr('href') || '').slice(7).split('?')[0];
        for (const piece of raw.split(/[,;]/)) {
            addEmail(decodeURIComponent(piece).trim(), 'mailto');
        }
    });

    $('a[href^="tel:"]').each((_, el) => {
        const raw = ($(el).attr('href') || '').slice(4).split('?')[0];
        const norm = normalizePhone(decodeURIComponent(raw));
        if (norm) phonesSet.add(norm);
    });

    // 2. JSON-LD Organization metadata
    const jsonLd = extractJsonLdOrg($);
    if (jsonLd.email) addEmail(jsonLd.email, 'json_ld');
    if (jsonLd.telephone) {
        const norm = normalizePhone(jsonLd.telephone);
        if (norm) phonesSet.add(norm);
    }

    // 3. Visible text scan (strip scripts/styles and pad element boundaries to prevent glued tokens)
    const $clone = cheerio.load(html || '');
    $clone('script, style, noscript, svg').remove();
    const spacedHtml = ($clone('body').html() || '').replace(/<[^>]+>/g, ' ');
    const visibleText = cheerio.load(`<div>${spacedHtml}</div>`).text() || '';

    for (const match of visibleText.matchAll(EMAIL_REGEX)) {
        addEmail(match[0], 'page_text');
    }
    for (const match of visibleText.matchAll(OBFUSCATED_EMAIL_REGEX)) {
        addEmail(`${match[1]}@${match[2]}.${match[3]}`, 'deobfuscated_text');
    }
    for (const match of visibleText.matchAll(PHONE_REGEX)) {
        const norm = normalizePhone(match[0]);
        if (norm && norm.startsWith('+')) phonesSet.add(norm);
    }

    const title = ($('title').first().text() || '').trim().slice(0, 200);
    const metaDescription = ($('meta[name="description"]').attr('content') || $('meta[property="og:description"]').attr('content') || '').trim().slice(0, 400);
    const ogSiteName = ($('meta[property="og:site_name"]').attr('content') || '').trim();
    const socials = extractSocialLinks($, pageUrl);
    const techStack = options.includeTechStack === false ? [] : detectTechStack(html, headers);

    return {
        title,
        metaDescription,
        ogSiteName,
        jsonLd,
        emails: Array.from(emailsMap.values()),
        phones: Array.from(phonesSet),
        socials,
        techStack,
        $,
    };
}

export function identifyMailProvider(mxHosts = []) {
    const joined = mxHosts.join(' ').toLowerCase();
    if (!joined) return 'none_detected';
    if (/aspmx\.l\.google\.com|googlemail\.com|smtp\.google\.com/.test(joined)) return 'Google Workspace';
    if (/mail\.protection\.outlook\.com|outlook\.com/.test(joined)) return 'Microsoft 365';
    if (/zoho\.com|zoho\.eu/.test(joined)) return 'Zoho Mail';
    if (/protonmail\.ch|proton\.me/.test(joined)) return 'Proton Mail';
    if (/messagingengine\.com|fastmail/.test(joined)) return 'Fastmail';
    if (/mimecast\.com/.test(joined)) return 'Mimecast';
    if (/pphosted\.com|proofpoint/.test(joined)) return 'Proofpoint';
    if (/cloudflare\.net/.test(joined)) return 'Cloudflare Email Routing';
    if (/amazonses\.com|awsapps\.com/.test(joined)) return 'Amazon WorkMail / SES';
    if (/improvmx\.com/.test(joined)) return 'ImprovMX';
    if (/yahoodns\.net/.test(joined)) return 'Yahoo Business';
    return 'Custom / Other';
}

export async function resolveDnsEmailSignals(domain) {
    const result = {
        emailProvider: 'unknown',
        mxRecords: [],
        hasSpf: false,
        hasDmarc: false,
    };
    try {
        const mx = await dns.resolveMx(domain);
        mx.sort((a, b) => a.priority - b.priority);
        result.mxRecords = mx.map((m) => m.exchange.toLowerCase()).slice(0, 5);
        result.emailProvider = identifyMailProvider(result.mxRecords);
    } catch {
        result.emailProvider = 'none_detected';
    }
    try {
        const txt = await dns.resolveTxt(domain);
        const flat = txt.map((arr) => arr.join('')).join('\n').toLowerCase();
        result.hasSpf = flat.includes('v=spf1');
    } catch {
        // ignore
    }
    try {
        const dmarc = await dns.resolveTxt(`_dmarc.${domain}`);
        const flat = dmarc.map((arr) => arr.join('')).join('\n').toLowerCase();
        result.hasDmarc = flat.includes('v=dmarc1');
    } catch {
        // ignore
    }
    return result;
}
