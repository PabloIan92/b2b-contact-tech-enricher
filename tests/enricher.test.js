import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIp, normalizeDomainInput, parseRobotsTxt, isPathAllowedByRobots } from '../src/ssrf.js';
import { classifyEmail, normalizePhone, extractPageData, identifyMailProvider, discoverContactPages } from '../src/extractors.js';

test('SSRF blocks private, loopback, CGNAT, metadata, and IPv6 ULA/link-local IPs', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1']) {
        assert.equal(isPrivateIp(ip), true, `Expected ${ip} to be blocked`);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '104.21.44.12', '2606:4700:4700::1111']) {
        assert.equal(isPrivateIp(ip), false, `Expected ${ip} to be allowed`);
    }
});

test('normalizeDomainInput rejects localhost, internal hosts, and non-http protocols', () => {
    assert.equal(normalizeDomainInput('http://localhost:8080'), null);
    assert.equal(normalizeDomainInput('file:///etc/passwd'), null);
    assert.equal(normalizeDomainInput('http://user:pass@example.com'), null);
    assert.equal(normalizeDomainInput('intranet.local'), null);
    const ok = normalizeDomainInput('www.stripe.com');
    assert.equal(ok.domain, 'stripe.com');
    assert.equal(ok.url, 'https://www.stripe.com/');
});

test('robots.txt parser respects Disallow rules for *', () => {
    const disallowed = parseRobotsTxt('User-agent: *\nDisallow: /admin\nDisallow: /private/\nUser-agent: Googlebot\nDisallow: /secret');
    assert.deepEqual(disallowed, ['/admin', '/private/']);
    assert.equal(isPathAllowedByRobots('/contact', disallowed), true);
    assert.equal(isPathAllowedByRobots('/admin/login', disallowed), false);
});

test('extractPageData extracts emails, de-obfuscated emails, phones, socials, JSON-LD, and tech stack cleanly', () => {
    const html = `
    <html lang="en">
      <head>
        <title>Acme Cloud — Enterprise Billing</title>
        <meta name="description" content="Modern billing API for SaaS teams." />
        <script src="https://js.stripe.com/v3/"></script>
        <script src="https://js.hs-scripts.com/12345.js"></script>
        <script type="application/ld+json">
          {"@type":"Organization","name":"Acme Cloud Inc.","legalName":"Acme Cloud LLC","address":{"streetAddress":"100 Main St","addressLocality":"Austin","addressCountry":"US"}}
        </script>
      </head>
      <body>
        <a href="mailto:sales@acmecloud.com">Email Sales</a>
        <a href="tel:+1-512-555-0199">Call Us</a>
        <p>Support: help [at] acmecloud [dot] com</p>
        <p>Ignore image asset: logo@2x.png and placeholder@example.com</p>
        <a href="https://www.linkedin.com/company/acmecloud">LinkedIn</a>
        <a href="https://github.com/acmecloud">GitHub</a>
        <a href="/contact-us">Contact Us</a>
        <a href="/about">About</a>
      </body>
    </html>`;

    const res = extractPageData(html, 'https://acmecloud.com/', 'acmecloud.com', { server: 'cloudflare', 'x-vercel-id': 'iad1::123' });
    assert.equal(res.jsonLd.companyName, 'Acme Cloud Inc.');
    assert.equal(res.jsonLd.legalName, 'Acme Cloud LLC');
    assert.equal(res.jsonLd.address, '100 Main St, Austin, US');
    const foundEmails = res.emails.map((e) => e.email).sort();
    assert.deepEqual(foundEmails, ['help@acmecloud.com', 'sales@acmecloud.com']);
    assert.deepEqual(res.phones, ['+15125550199']);
    assert.equal(res.socials.linkedin, 'https://www.linkedin.com/company/acmecloud');
    assert.equal(res.socials.github, 'https://github.com/acmecloud');
    const techNames = res.techStack.map((t) => t.name);
    assert.ok(techNames.includes('Stripe'));
    assert.ok(techNames.includes('HubSpot'));
    assert.ok(techNames.includes('Cloudflare'));
    assert.ok(techNames.includes('Vercel'));

    const contactPages = discoverContactPages(res.$, 'https://acmecloud.com/', 'acmecloud.com', 4);
    assert.equal(contactPages[0], 'https://acmecloud.com/contact-us');
});

test('classifyEmail enforces role classification and filters fake/asset emails', () => {
    assert.equal(classifyEmail('sprite@2x.png', 'acme.com'), null);
    assert.equal(classifyEmail('test@example.com', 'acme.com'), null);
    const role = classifyEmail('sales@acme.com', 'acme.com');
    assert.equal(role.type, 'role_business');
    assert.ok(role.confidence >= 90);
});

test('normalizePhone filters dates and normalizes E.164', () => {
    assert.equal(normalizePhone('+1 (415) 555-2671'), '+14155552671');
    assert.equal(normalizePhone('20261206'), null);
});

test('identifyMailProvider identifies major B2B email providers', () => {
    assert.equal(identifyMailProvider(['aspmx.l.google.com']), 'Google Workspace');
    assert.equal(identifyMailProvider(['acme-com.mail.protection.outlook.com']), 'Microsoft 365');
    assert.equal(identifyMailProvider(['mx.zoho.com']), 'Zoho Mail');
});
