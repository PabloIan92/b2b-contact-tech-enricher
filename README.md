# B2B Website Contact, Email & Tech Stack Enricher

Stop chaining 3 separate enrichment tools or paying for slow headless browsers to qualify B2B leads. This browserless Apify Actor enriches company domains with publicly displayed business emails, normalized phone numbers, social links, JSON-LD company metadata, **42 tech stack fingerprints**, and public **DNS MX/SPF/DMARC** mail provider signals in under 60 seconds.

Built for **B2B growth teams, revops engineers, outbound agencies, CRM pipelines, and n8n/Make developers**.

[Run on Apify Store](https://apify.com/pabloian92/b2b-contact-tech-enricher) | [GitHub Source](https://github.com/PabloIan92/b2b-contact-tech-enricher)

## Quickstart (Copy-Paste in <60 Seconds)

Run synchronously via the Apify REST API (or click **Try for free** on the [Apify Actor page](https://apify.com/pabloian92/b2b-contact-tech-enricher)):

```bash
curl -X POST "https://api.apify.com/v2/acts/pabloian92~b2b-contact-tech-enricher/run-sync-get-dataset-items?token=YOUR_APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "domains": ["apify.com", "stripe.com", "linear.app"],
    "maxPagesPerDomain": 4,
    "includeTechStack": true,
    "includeDnsSignals": true,
    "roleBasedEmailsOnly": false,
    "respectRobotsTxt": true
  }'
```

Or invoke directly via Apify CLI:

```bash
apify call pabloian92/b2b-contact-tech-enricher --input='{"domains":["apify.com","linear.app"],"maxPagesPerDomain":3}'
```

## What This Actor Extracts

For every company domain, the Actor fetches the homepage plus automatically discovered public contact, about, imprint, and legal pages using pure Node.js HTTP, Cheerio, and DNS lookups:

- **Public Business Emails with Confidence Scores:** Extracts emails from `mailto:` links, JSON-LD `Organization` blocks, and de-obfuscated public text with `type` (`role_business` vs `named_or_other`), `matchesDomain`, `confidence` (0-99), `sourceMethod`, and `sourceUrl`. Set `roleBasedEmailsOnly: true` for department-only outreach (`sales@`, `info@`, `hello@`, `support@`, `partners@`).
- **Normalized Phones & Verified Social Profiles:** E.164 phone normalization plus profile URLs for LinkedIn, X/Twitter, GitHub, Instagram, Facebook, YouTube, and TikTok.
- **Company Metadata (JSON-LD + OpenGraph):** `companyName`, `legalName`, `description`, and physical `address` when published.
- **42 Tech Stack Fingerprints:** Detects E-commerce & CMS (Shopify, WooCommerce, WordPress, Webflow, Wix, Squarespace, Framer, Magento, BigCommerce), Frameworks (Next.js, Nuxt, Astro, React, Vue.js, Tailwind CSS), Analytics & Ads (GA4, GTM, Meta Pixel, TikTok Pixel, LinkedIn Insight, Segment, PostHog, Hotjar, Mixpanel, Plausible), CRM & Chat (HubSpot, Klaviyo, Mailchimp, Intercom, Zendesk, Crisp, Drift, Gorgias), Payments (Stripe, PayPal, Klarna), and CDN/Hosting (Cloudflare, Vercel, Netlify, AWS CloudFront, Fastly).
- **Public DNS Mail Provider & Deliverability Signals:** Resolves MX and TXT records to identify Google Workspace, Microsoft 365, Zoho Mail, Proton Mail, Fastmail, Mimecast, Proofpoint, plus `hasSpf` and `hasDmarc` booleans.
- **Verified extraction core:** Covered by 7 automated unit tests (`npm test`) validating email extraction, confidence scoring, tech detection, DNS provider matching, and SSRF guards.

## Sample Output

Each domain emits one structured JSON record in the default Dataset, plus a run-level KPI report under `SUMMARY` in the Key-Value Store:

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

## Transparent Pay-Per-Event Pricing & ROI

| Event | Price (USD) | Effective Rate | When Charged |
| :--- | :---: | :---: | :--- |
| `domain-enriched` | **$0.005** | $5.00 per 1,000 domains | Once per domain returning real extracted data |
| `apify-actor-start` | **$0.00005** | One-time per run | Actor run initialization |

- **Manual vs. Automated ROI:** Manually checking 200 prospect websites for contact emails, tech stack, and mail provider takes ~6-10 hours of SDR research. This Actor enriches 200 domains in minutes for **$1.00** (`200 x $0.005`), replacing 3 separate SaaS enrichment tools in one run.
- **Apify Free Tier:** Apify's free tier ($5/month platform credit) covers up to **990+ enriched domains per month**.
- **Zero-charge guarantee on failures:** Unreachable, parked, invalid, or SSRF-blocked domains cost **$0**.

## Security, Zero-Credentials & Privacy

- **Zero-credentials & read-only:** Reads only publicly displayed business web pages and public DNS records. Requires no logins, cookies, or third-party enrichment API keys.
- **Strict SSRF & `robots.txt` compliance:** Respects `robots.txt` by default (`respectRobotsTxt: true`) and validates DNS resolution against loopback, RFC1918 private networks, CGNAT, link-local, and cloud metadata endpoints.
- **Stateless & no data stored externally:** All output is written exclusively to your own Apify Dataset and Key-Value Store. Use extracted business contacts responsibly in compliance with GDPR, CCPA, and CAN-SPAM.

## FAQ & Limitations

### Does this Actor guess personal emails or bypass logins?
No. It extracts only emails publicly published on the company's website (such as `mailto:` links, contact pages, and JSON-LD blocks). It never guesses unverified personal addresses or bypasses authentication/CAPTCHAs.

### How does it handle JavaScript-only single-page sites or strict bot walls?
Because it is browserless (pure HTTP + Cheerio for speed and low compute cost), sites that render all contact details purely via client-side JavaScript or block non-browser traffic with anti-bot challenges may return only DNS signals and basic HTML metadata.

### How fast can I enrich a batch of domains and connect it to n8n or Make?
Set `maxConcurrency` (default `5`) and call the synchronous REST endpoint above or use the official Apify node in n8n/Make. Typical runs finish in seconds per batch and output flat JSON ready for HubSpot, Airtable, or Google Sheets.
