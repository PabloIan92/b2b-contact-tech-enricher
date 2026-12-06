import { pathToFileURL } from 'node:url';
import { Actor, log } from 'apify';
import {
    isPathAllowedByRobots,
    normalizeDomainInput,
    parseRobotsTxt,
    safeFetch,
} from './ssrf.js';
import {
    discoverContactPages,
    extractPageData,
    resolveDnsEmailSignals,
} from './extractors.js';

async function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

export async function enrichSingleDomain(rawDomain, options = {}) {
    const normalized = normalizeDomainInput(rawDomain);
    if (!normalized) {
        return {
            input: rawDomain,
            status: 'invalid_domain',
            error: 'Invalid or non-public domain/URL',
            enriched: false,
        };
    }

    const { domain, hostname, origin, url: startUrl } = normalized;
    const maxPages = Math.min(Math.max(Number(options.maxPagesPerDomain) || 4, 1), 10);
    const includeTechStack = options.includeTechStack !== false;
    const includeDnsSignals = options.includeDnsSignals !== false;
    const roleBasedEmailsOnly = Boolean(options.roleBasedEmailsOnly);
    const respectRobotsTxt = options.respectRobotsTxt !== false;

    const dnsPromise = includeDnsSignals
        ? resolveDnsEmailSignals(domain)
        : Promise.resolve(null);

    let disallowedPaths = [];
    if (respectRobotsTxt) {
        try {
            const robotsRes = await safeFetch(`${origin}/robots.txt`, {
                timeoutMs: 5000,
                maxRetries: 0,
                maxBytes: 128 * 1024,
                accept: 'text/plain,*/*;q=0.5',
            });
            if (robotsRes.ok && robotsRes.body) {
                disallowedPaths = parseRobotsTxt(robotsRes.body);
            }
        } catch {
            // robots.txt unavailable -> proceed politely
        }
    }

    let homeRes;
    try {
        homeRes = await safeFetch(startUrl, { timeoutMs: 10000, maxRetries: 2 });
    } catch (err) {
        const dnsSignals = await dnsPromise;
        return {
            input: rawDomain,
            domain,
            url: startUrl,
            status: 'fetch_failed',
            error: String(err?.message || err),
            dnsSignals,
            enriched: false,
        };
    }

    if (!homeRes.ok || !homeRes.body) {
        const dnsSignals = await dnsPromise;
        return {
            input: rawDomain,
            domain,
            url: homeRes.finalUrl || startUrl,
            httpStatus: homeRes.status,
            status: 'http_error',
            error: `HTTP ${homeRes.status}`,
            dnsSignals,
            enriched: false,
        };
    }

    const pagesCrawled = [homeRes.finalUrl];
    const homeData = extractPageData(homeRes.body, homeRes.finalUrl, domain, homeRes.headers, {
        includeTechStack,
        roleBasedEmailsOnly,
    });

    const emailsByAddr = new Map();
    for (const e of homeData.emails) emailsByAddr.set(e.email, e);
    const phonesSet = new Set(homeData.phones);
    const socials = { ...homeData.socials };
    const techMap = new Map();
    for (const t of homeData.techStack) techMap.set(t.name, t);

    let jsonLd = { ...homeData.jsonLd };

    // Discover and politely crawl up to (maxPages - 1) contact/about/legal pages
    if (maxPages > 1) {
        const candidatePages = discoverContactPages(homeData.$, homeRes.finalUrl, hostname, maxPages + 2);
        let fetchedExtra = 0;
        for (const pageUrl of candidatePages) {
            if (fetchedExtra >= maxPages - 1) break;
            try {
                const u = new URL(pageUrl);
                if (respectRobotsTxt && !isPathAllowedByRobots(u.pathname, disallowedPaths)) {
                    continue;
                }
                await sleep(350 + Math.floor(Math.random() * 250));
                const pageRes = await safeFetch(pageUrl, { timeoutMs: 8000, maxRetries: 1 });
                if (!pageRes.ok || !pageRes.body || !pageRes.contentType.includes('html')) continue;
                fetchedExtra += 1;
                pagesCrawled.push(pageRes.finalUrl);

                const pageData = extractPageData(pageRes.body, pageRes.finalUrl, domain, pageRes.headers, {
                    includeTechStack,
                    roleBasedEmailsOnly,
                });

                for (const e of pageData.emails) {
                    const prev = emailsByAddr.get(e.email);
                    if (!prev || e.confidence > prev.confidence) emailsByAddr.set(e.email, e);
                }
                for (const p of pageData.phones) phonesSet.add(p);
                for (const [k, v] of Object.entries(pageData.socials)) {
                    if (!socials[k]) socials[k] = v;
                }
                for (const t of pageData.techStack) {
                    if (!techMap.has(t.name)) techMap.set(t.name, t);
                }
                if (!jsonLd.companyName && pageData.jsonLd.companyName) jsonLd = { ...pageData.jsonLd, ...jsonLd };
                if (!jsonLd.address && pageData.jsonLd.address) jsonLd.address = pageData.jsonLd.address;
            } catch {
                // Non-fatal subpage failure
            }
        }
    }

    const dnsSignals = await dnsPromise;
    const emails = Array.from(emailsByAddr.values()).sort((a, b) => b.confidence - a.confidence);
    const phones = Array.from(phonesSet);
    const techStack = Array.from(techMap.values());
    const companyName = jsonLd.companyName || homeData.ogSiteName || homeData.title.split(/[|\-–—]/)[0].trim() || domain;

    const hasUsefulData =
        emails.length > 0 ||
        phones.length > 0 ||
        Object.keys(socials).length > 0 ||
        techStack.length > 0 ||
        Boolean(homeData.title);

    return {
        domain,
        url: homeRes.finalUrl,
        httpStatus: homeRes.status,
        status: 'ok',
        companyName,
        legalName: jsonLd.legalName || null,
        description: jsonLd.description || homeData.metaDescription || null,
        address: jsonLd.address || null,
        primaryEmail: emails[0]?.email || null,
        emails,
        emailCount: emails.length,
        phones,
        socials,
        techStack,
        techStackNames: techStack.map((t) => t.name),
        emailProvider: dnsSignals?.emailProvider || null,
        dnsSignals,
        pagesCrawled,
        publiclyDisplayedData: true,
        scrapedAt: new Date().toISOString(),
        enriched: hasUsefulData,
    };
}

async function runPool(items, concurrency, worker) {
    const results = new Array(items.length);
    let idx = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (true) {
            const current = idx;
            idx += 1;
            if (current >= items.length) break;
            results[current] = await worker(items[current], current);
        }
    });
    await Promise.all(workers);
    return results;
}

export async function runActor() {
    await Actor.init();
    const t0 = Date.now();
    const input = (await Actor.getInput()) || {};
    const rawDomains = Array.isArray(input.domains) && input.domains.length > 0
        ? input.domains
        : ['stripe.com', 'apify.com', 'linear.app'];

    const uniqueDomains = Array.from(new Set(rawDomains.map((d) => String(d).trim()).filter(Boolean)));
    const concurrency = Math.min(Math.max(Number(input.maxConcurrency) || 5, 1), 15);
    const isPayPerEvent = process.env.APIFY_IS_AT_HOME === '1' || process.env.ACTOR_TEST_PAY_PER_EVENT === 'true';

    log.info(`Starting B2B Contact & Tech Stack Enricher for ${uniqueDomains.length} domain(s) (concurrency=${concurrency})`);

    let enrichedCount = 0;
    let failedCount = 0;
    let totalEmailsFound = 0;
    let totalTechSignals = 0;
    let chargedEvents = 0;
    let budgetExhausted = false;

    await runPool(uniqueDomains, concurrency, async (dom) => {
        if (budgetExhausted) return;
        const result = await enrichSingleDomain(dom, input);
        const { enriched, ...outputItem } = result;

        if (enriched) {
            if (isPayPerEvent) {
                try {
                    const charge = await Actor.charge({ eventName: 'domain-enriched', count: 1 });
                    chargedEvents += charge.chargedCount || 0;
                    if (charge.eventChargeLimitReached) {
                        budgetExhausted = true;
                        log.info('Pay-per-event budget limit reached; stopping cleanly.');
                    }
                } catch (err) {
                    log.warning(`Charge warning for ${dom}: ${err?.message || err}`);
                }
            }
            enrichedCount += 1;
            totalEmailsFound += outputItem.emailCount || 0;
            totalTechSignals += outputItem.techStack?.length || 0;
        } else {
            failedCount += 1;
        }

        await Actor.pushData(outputItem);
    });

    const summary = {
        domainsRequested: uniqueDomains.length,
        domainsEnriched: enrichedCount,
        domainsFailed: failedCount,
        successRatePct: uniqueDomains.length > 0 ? Math.round((enrichedCount / uniqueDomains.length) * 100) : 0,
        totalEmailsFound,
        totalTechSignals,
        chargedEvents,
        durationMs: Date.now() - t0,
        completedAt: new Date().toISOString(),
    };

    await Actor.setValue('SUMMARY', summary);
    log.info('Enrichment complete', summary);
    await Actor.exit();
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
    await runActor();
}
