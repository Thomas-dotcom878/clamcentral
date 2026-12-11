# clamcentral.com

CLAMcentral rebuilt with Astro + Tailwind, hosted on Cloudflare.

## Where things are

| File | What it controls |
| --- | --- |
| `src/styles/global.css` | Site-wide fonts and colors (Poppins 18px / 1.35em body, Boldonse headlines) |
| `src/data/site.ts` | Top menu, footer links, donation link |
| `src/components/Header.astro`, `Footer.astro` | The black header bar and the cream footer on every page |
| `src/components/Button.astro` | The standard dark button |
| `src/pages/index.astro` | The homepage |
| `public/images/` | Pictures used on the pages |

Page addresses match the old WordPress site (for example `/about/`), so existing links keep working.

## Site search

Visitors search at `/search/` (the magnifier in the top bar). Searches never touch the files live: they use an index of every page, every PDF inside every download, and the YouTube videos.

| Part | Where |
| --- | --- |
| Builds the index | `scripts/build-search-index.mjs` → `public/_search/index.json` (`npm run build`, then `npm run search-index`) |
| Rebuilds it automatically | `.github/workflows/search-index.yml`: every Monday, or GitHub → Actions → Search index → Run workflow |
| Answers searches, keeps the log, sends the daily email | `worker/search.js` |
| Extra words for a resource | `src/data/search-keywords.json` |

Results link to the page that offers each download, never straight to the file, so sign-up pages keep working.

**One-time setup in Cloudflare and GitHub**

1. Search log: the D1 database `clamcentral-search` is created on the first deploy. If the deploy says it can't create it, make it in Cloudflare (Storage & Databases → D1 → Create, name `clamcentral-search`) and add its `database_id` in `wrangler.jsonc`.
2. Daily email (7 AM Eastern, to tom@clamcentral.com): in the Cloudflare dashboard, open Email Service, onboard `clamcentral.com` for sending and verify tom@clamcentral.com as a destination address. Onboarding adds records under `cf-bounce.clamcentral.com` only; your normal email (MX) is not changed.
3. Report web page (optional): add a Secret `REPORT_KEY` (any long password) in Worker → Settings → Variables and Secrets, then open `https://www.clamcentral.com/api/search-report?key=THAT-PASSWORD`.
4. Single PDFs: in Cloudflare, R2 → Manage API tokens → Create API token, permission "Object Read & Write", bucket `clamcentral-files`. Add its Access Key ID and Secret Access Key to GitHub as the repository secrets `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`. The Search index action then copies every PDF inside every zip to R2 under `/pdfs/...`, and results open single PDFs.
5. YouTube videos: create a YouTube Data API key (Google Cloud console → APIs & Services → enable "YouTube Data API v3" → Credentials → API key) and add it to GitHub as the repository secret `YOUTUBE_API_KEY`.

## Still to do

- Connect the newsletter sign-up form to ActiveCampaign (it doesn't send yet).
- Replace the SureCart donation link with a PayPal donation link.
- Rebuild the other pages.
- Serve the PDFs from Cloudflare R2 at their old `/wp-content/uploads/...` addresses.
