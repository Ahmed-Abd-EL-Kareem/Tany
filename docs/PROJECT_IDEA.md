# PROJECT_IDEA.md

> Project name: **Tany (تاني)**. In Egyptian Arabic "tany" means "again", which fits the goal: bring customers back again. Not yet verified: domain, social handles, and Egyptian trademark availability. Tappy, an existing competitor, has a similar-sounding name, so check for confusion before committing to the public brand.

Related files: `PROJECT_RULES.md`, `ARCHITECTURE.md`, `PROJECT_PLAN.md`, `PROJECT_PHASES.md`, `phases/phase-0.md` ... `phases/phase-10.md`, `ANTIGRAVITY_SETUP.md`.

## 1. One-line pitch
Tany is a B2B SaaS that lets Egyptian local businesses (cafes, barbershops, car washes, salons) run digital stamp/reward loyalty cards that live in the customer's phone wallet, with no app and no cashier hardware.

## 2. Who pays, who uses
| Actor | Role | Pays? |
|---|---|---|
| Super admin (us) | Runs the platform: shops, plans, subscriptions, support | n/a |
| Shop owner | Creates shop, branding, branches, staff, programs, reads analytics | Yes (subscription) |
| Shop manager | Runs branches, staff, programs, analytics | No |
| Employee | Finds/scans a customer and adds stamps or redeems rewards (mobile-first) | No |
| End customer | Scans a QR, joins with name + phone, saves the card to the wallet | No (free) |

## 3. Core customer journey
1. Owner signs up, creates the shop, sets branding (logo, colors).
2. Owner creates a loyalty program (e.g. buy 9 coffees, get the 10th free).
3. System generates a join QR code for the shop counter.
4. Customer scans the QR, enters name + phone (with marketing consent choice), gets a card.
5. Customer saves the card to Google Wallet (Apple Wallet later) or uses the browser fallback card.
6. On each visit an employee stamps the card. The wallet card updates.
7. At the reward threshold the employee redeems the reward.
8. Owner sees analytics: visits, returning customers, inactive customers, staff activity.

## 4. Competitive reality
The space already has competitors (for example BTAQA, which is Gulf-focused, and reportedly Tappy in Egypt, not independently verified). We must not ship a plain stamp-card clone. Differentiators to validate:
- Arabic-first (Egyptian dialect) experience and local support.
- Stronger retention analytics (who stopped coming, who is near a reward).
- Better staff controls and fraud protection.
- Multi-branch management from one account.
- Fair local pricing (initial hypothesis to test: ~299 / 599 / 999+ EGP per month).
- Retention campaigns (consent-based, cost-aware).
First real-world step: interview 20 shops, get 5 pilot merchants before heavy building.

## 5. Per-shop branding (key feature)
Each shop has its own brand: logo, dark logo, favicon, colors, radius, font from an allowlist.
- Backend stores, validates (hex + contrast), computes derived tokens, versions them, and serves them (`/me`, `/public/brand/:slug`).
- Frontend applies tokens as CSS variables; shops pick tokens, never inject CSS.
- Owner, manager and employees of a shop all see that shop's brand after login. Super admin sees the platform brand.
- The same brand data drives the dashboard, employee POS screen, Google Wallet card, QR stand PDFs and emails.

## 6. Three dashboards, one app
| Area | Users | Purpose |
|---|---|---|
| `/admin` | Super admin | Shops, plans, subscriptions, stats, audit logs, impersonation (logged) |
| `/dashboard` | Owner, manager | Branding, branches, staff, programs, customers, analytics |
| `/pos` | Employee | Mobile-first stamping and redeeming |
Plus public customer pages: join page and browser fallback card.

## 7. Business model
- Monthly subscription per shop (plans limit branches, staff, programs, features).
- Optional one-time setup/onboarding fee (branding + printed QR stand).
- MVP billing: manual collection (InstaPay / bank transfer), super admin activates subscriptions. Automatic billing (Paymob) later.

## 8. Wallet strategy
- Google Wallet first (free, available in Egypt for passes; Android is the large majority in Egypt).
- Browser fallback card for devices without wallet support.
- Apple Wallet later: requires the paid Apple Developer Program ($99/year). Not part of the free MVP.
- Database is the source of truth. Wallet passes only display synchronized data.

## 9. Messaging strategy
- Development: unofficial libraries (Baileys / WAHA) behind a provider interface, spare SIM only, never shipped to real merchants (terms of service and ban risk).
- Production: official WhatsApp Cloud API (check current pricing) or manual `wa.me` links. Marketing messages require explicit consent.
- MVP can skip phone OTP and rely on rate limiting.

## 10. Legal and privacy
We store customer names, phones, visit history. Egypt's Personal Data Protection Law (No. 151 of 2020) applies. Needs: consent records, privacy policy, data export and deletion, retention rules, security measures, and Egyptian legal advice before commercial launch.

## 11. How the project is built
- Backend first: **modular monolith** (see `ARCHITECTURE.md`), REST, Postgres, Redis, Better Auth, OpenAPI/Swagger docs, Docker.
- Developed in **Google Antigravity with Gemini 3.8 Flash**, under strict rules (`PROJECT_RULES.md`): every step is planned with `elephant-goldfish` and approved by the owner, implemented with `typescript-lsp` and `code-simplifier`, unit tested, and reviewed with `code-review`. Every phase ends with a full integration test run, a Swagger update, and a report listing the routes added.
- 11 phases (0 to 10), each described in its own file under `phases/`.

## 12. Non-goals for the MVP
Apple Wallet, automatic subscription payments, WhatsApp campaigns at scale, POS integrations, white-label, microservices, GraphQL.

## 13. Success criteria
- 5 pilot shops live, 10-20 paying shops within ~90 days of launch.
- Stamp flow under 5 seconds for an employee.
- Zero cross-tenant data leaks (verified by tests).
