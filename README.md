# B2B Website Contact, Email & Tech Stack Enricher

Enrich company domains with publicly displayed business contacts, 35+ technology stack signals, JSON-LD company profiles, and DNS email-provider intelligence — in a single fast, browserless run.

Built for B2B lead generation, CRM enrichment, sales prospecting, and n8n/Make automation workflows.

## What this Actor extracts

For every company domain or URL, this Actor crawls the homepage plus automatically discovered public contact, about, imprint, and legal pages (respecting `robots.txt` and strict SSRF protections) without launching a slow headless browser:

- **Public Business Emails:** Extracted from `mailto:` links, JSON-LD `Organization` blocks, and de-obfuscated public text, enriched with `type` (`role_business` vs `named_or_other`), `matchesDomain`, `confidence` score (0–99), `sourceMethod`, and exact `sourceUrl`. Includes optional `roleBasedEmailsOnly` mode for GDPR-friendly department outreach (`sales@`, `info@`, `hello@`, `support@`, `partners@`).
- **Normalized Phone Numbers & Social Profiles:** E.164 phone normalization plus verified profile links for LinkedIn, X/Twitter, GitHub, Instagram, Facebook, YouTube, and TikTok.
- **Company Metadata (JSON-LD + OpenGraph):** `companyName`, `legalName`, `description`, and physical `address` when published.
- **35+ Tech Stack Fingerprints:** Detects E-commerce & CMS (Shopify, WooCommerce, WordPress, Webflow, Wix, Squarespace, Framer, Magento, BigCommerce), Frameworks (Next.js, Nuxt, Astro, React, Vue.js, Tailwind CSS), Analytics & Ads (GA4, GTM, Meta Pixel, TikTok Pixel, LinkedIn Insight, Segment, PostHog, Hotjar, Mixpanel, Plausible), CRM & Chat (HubSpot, Klaviyo, Mailchimp, Intercom, Zendesk, Crisp, Drift, Gorgias), Payments (Stripe, PayPal, Klarna), and CDN/Hosting (Cloudflare, Vercel, Netlify, AWS CloudFront, Fastly).
- **Public DNS Mail Provider & Deliverability Signals:** Resolves public MX and TXT records to detect **Google Workspace**, **Microsoft 365**, **Zoho Mail**, **Proton Mail**, **Fastmail**, **Mimecast**, **Proofpoint**, plus **SPF** and **DMARC** configuration flags.

## Why choose this Actor?

- **2-in-1 enrichment:** Combines website contact extraction, tech-stack lookup, and DNS MX intelligence in one run instead of chaining 3 separate Actors.
- **Browserless speed & low platform cost:** Pure Node.js HTTP + Cheerio + DNS means 5–10x lower compute consumption than Playwright/Puppeteer scrapers.
- **Pay only for real results:** `$0.005` per successfully enriched domain (`$5` per 1,000 domains) + `$0.00005` Actor start. **Zero charge** on unreachable, invalid, or failed domains.

## Input example

```json
{
  "domains": [
    "apify.com",
    "stripe.com",
    "linear.app"
  ],
  "maxPagesPerDomain": 4,
  "includeTechStack": true,
  "includeDnsSignals": true,
  "roleBasedEmailsOnly": false,
  "respectRobotsTxt": true,
  "maxConcurrency": 5
}
```

## Output example

Each enriched domain is saved as a structured item in the default Dataset, and a run-level KPI report is stored under `SUMMARY` in the default Key-Value Store.

```json
{
  "domain": "apify.com",
  "url": "https://apify.com/",
  "httpStatus": 200,
  "status": "ok",
  "companyName": "Apify",
  "legalName": null,
  "description": "Full-stack platform for web scraping and browser automation.",
  "address": null,
  "primaryEmail": "hello@apify.com",
  "emails": [
    {
      "email": "hello@apify.com",
      "type": "role_business",
      "matchesDomain": true,
      "confidence": 99,
      "sourceMethod": "mailto",
      "sourceUrl": "https://apify.com/contact"
    }
  ],
  "emailCount": 1,
  "phones": [],
  "socials": {
    "linkedin": "https://www.linkedin.com/company/apifytech",
    "github": "https://github.com/apify"
  },
  "techStack": [
    { "name": "Next.js", "category": "Framework" },
    { "name": "HubSpot", "category": "CRM & Marketing" },
    { "name": "Intercom", "category": "Support & Chat" },
    { "name": "AWS CloudFront", "category": "CDN & Hosting" }
  ],
  "techStackNames": ["Next.js", "HubSpot", "Intercom", "AWS CloudFront"],
  "emailProvider": "Google Workspace",
  "dnsSignals": {
    "emailProvider": "Google Workspace",
    "mxRecords": ["aspmx.l.google.com"],
    "hasSpf": true,
    "hasDmarc": true
  },
  "pagesCrawled": [
    "https://apify.com/",
    "https://apify.com/contact",
    "https://apify.com/about"
  ],
  "publiclyDisplayedData": true,
  "scrapedAt": "2026-12-06T13:00:00.000Z"
}
```

## Transparent Pay-Per-Event Pricing

| Event | Price | Notes |
| --- | --- | --- |
| `domain-enriched` | `$0.005` (`$5 / 1,000 domains`) | Charged only when a domain returns real extracted data |
| `apify-actor-start` | `$0.00005` | One-time run initialization |

## Automations (n8n, Make, Zapier & API)

Call via the Apify REST API or the official Apify node in **n8n** and **Make**:

```bash
curl -X POST "https://api.apify.com/v2/acts/pabloian92~b2b-contact-tech-enricher/run-sync-get-dataset-items?token=YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"domains": ["apify.com", "linear.app"], "maxPagesPerDomain": 3}'
```

## Public Data & Compliance

This Actor reads only publicly accessible business web pages and public DNS records. It never bypasses logins, paywalls, or CAPTCHAs, respects `robots.txt` when enabled, and enforces strict private-IP SSRF protection. Use extracted business contacts responsibly in compliance with GDPR, CCPA, and CAN-SPAM.
