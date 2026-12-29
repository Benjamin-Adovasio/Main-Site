# Adovasio Cloud shared footer

The adovasio.com checkout owns `shared/footer/head.html`, `footer.html`, `footer.css`, `footer.js` and the footer font. Apache expands two server-side includes (SSI) on the consumer’s origin. Keep the files in that checkout. The Cloud repository only needs the include directives.

## A complete static page

Place the head include after Cloud’s styles. Place the footer outside the main content and any width-constrained or transformed container. Preserve SSI comments during builds and minification.

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Adovasio Cloud</title>
  <!--#include virtual="/_adovasio-shared/footer/head.html" -->
</head>
<body>
  <main><h1>Adovasio Cloud</h1></main>
  <!--#include virtual="/_adovasio-shared/footer/footer.html" -->
</body>
</html>
```

The head fragment loads the stylesheet and deferred script once. The script initializes `[data-shared-footer]` on DOM readiness, updates the year and current page, then refreshes directory and service links independently. The HTML fallback includes the Cloud homepage, Nextcloud Login, scheduler and directory. No Cloud bootstrap code, API key, site-wide CSS or main-site scripts are required.

## URLs and security

Use these root-relative paths unchanged on **both** `https://adovasio.cloud` and `https://www.adovasio.cloud`. For example, the apex stylesheet resolves to `https://adovasio.cloud/_adovasio-shared/footer/footer.css`. Each host serves the shared files locally.

| Purpose | Path |
| --- | --- |
| SSI fragments | `/_adovasio-shared/footer/head.html` and `/_adovasio-shared/footer/footer.html` |
| Styles and script | `/_adovasio-shared/footer/footer.css` and `/_adovasio-shared/footer/footer.js` |
| Manrope 400–800 | `/_adovasio-shared/footer/manrope-latin-400-800.woff2` |
| Mark | `/_adovasio-shared/assets/images/adovasio-circle.png` |
| Directory | `/_adovasio-shared/assets/data/projects.json` and `/_adovasio-shared/assets/data/technologies.json` |
| Hosting links | `/_adovasio-shared/assets/data/services.json` |

Site navigation uses absolute destinations. Commercial hosting goes to `https://adovasio.cloud`. Keep the Nextcloud login and appointment URLs on `https://cloud.adovasio.com`. Only adovasio.com and its www host get the main-site styling hook. Do not set `data-canonical-host` on Cloud.

Keep existing CSP protections. The footer uses `'self'` for scripts, styles, connections, fonts and images. Its decorative CSS texture uses `data:` in `img-src`. No cross-origin fetch, wildcard CORS, shared cookies or inline JavaScript are needed. Avoid a cross-origin HTML base URL or global styles that override the scoped footer.

## Apache setup

Use the existing global [shared configuration](apache/adovasio-shared-footer.conf) and [module and installation instructions](apache/README.md). Its aliases map the two public prefixes to `${ADOVASIO_MAIN_ROOT}/shared/footer/` and `${ADOVASIO_MAIN_ROOT}/assets/`. On a separate Apache server, make the same checkout available there, with the correct root and shared aliases. DNS alone cannot serve those files.

For static HTML, use the following inside the Cloud TLS virtual host. Replace the example root with the actual public build directory. The include uses the existing global main checkout definition. Keep TLS, access rules and other site settings in the vhost.

```apache
ServerName adovasio.cloud
ServerAlias www.adovasio.cloud
Define ADOVASIO_CLOUD_ROOT "/var/www/adovasio.cloud"
DocumentRoot "${ADOVASIO_CLOUD_ROOT}"
Include "${ADOVASIO_MAIN_ROOT}/apache/adovasio-cloud-footer.conf.example"
```

The [Cloud snippet](apache/adovasio-cloud-footer.conf.example) enables SSI without execution for trusted HTML. Keep uploads outside that directory. If www redirects to the apex instead, preserve paths and query strings. Do not send the shared prefix to an SPA fallback.

For a reverse proxy, use `ProxyPass "/_adovasio-shared/" "!"` before the catch-all mapping. Replace directory filtering with the [proxied HTML setup](apache/README.md#reverse-proxied-html-consumers) used by Convert. Return uncompressed HTML with the literal directives, apply INCLUDES only to trusted HTML, exclude APIs and assets, and keep the expanded footer outside client hydration.

## Release and verification

1. Deploy the main checkout through the existing Gitea workflow. Configure DNS and TLS for both Cloud names. Test the Cloud vhost before making the links public. After server configuration changes run `sudo apachectl configtest`, then `sudo systemctl reload apache2` on a successful check.
2. Remove any temporary redirect to adovasio.com before promoting the domain. Confirm one expanded footer, no literal SSI comments, and successful same-origin asset requests at both names. Check the console, keyboard navigation and the Nextcloud links.
3. The Cloud homepage link is always present. In the main checkout’s `assets/data/services.json`, set each `cloudRoutes` entry’s `enabled` to `true` only after its destination works. The paths are `/web-hosting`, `/vps`, `/apps`, `/custom` and `/storage`. Disable the individual flag to roll back. Keep the local inquiry form and old bookmarks available.
4. Test `/contact.html?ref=39f2acf11a` and `/contact.html?ref=7e737cc781` on adovasio.com. The visitor chooses the Cloud link. Hosting goes to the root and managed apps go to `/apps` when enabled. Preserve repeated query values on Cloud. Draft keys stay local. Neither referral automatically redirects.
5. Keep the shared URLs stable. Apache requires revalidation of HTML and shared assets and disables SSI validators tied to the page alone. The footer requests JSON with `no-store`. Exclude these paths from immutable CDN caching and service worker caches. Future footer updates only need the main checkout updated wherever it is served.

## Visual conventions

Reuse the assets alias for `images/adovasio-circle.png`, `images/adovasio-primary-logo-transparent.png`, `images/cloud-stack.svg` and `fonts/manrope-latin.woff2` (Manrope 200–800, license in `fonts/OFL.txt`). The Cloud illustration defaults to a still image. Use the homepage’s `picture` markup to opt into `cloud-stack.svg#motion` only when the visitor allows motion. Use `assets/css/experience.css` and `assets/css/services.css` as references for the main site. The footer has its own font and scoped variables.

The site pairs near-black `--ink-950 #05080c` and `--ink-900 #080d13` with `--paper #f3f2ed`, `--blue #1677ff`, `--cyan #54c9ff` and `--cyan-soft #a7e6ff`. Use a 1340px maximum content width, `clamp(20px, 4vw, 64px)` gutters, tight headings, small uppercase eyebrows, pill-shaped actions and visible focus rings. Respect reduced motion.


## Web identity releases

The six sites use the same root-relative logo URL in their headers and the footer.
Publish Dashboard first on each Apache host. Verify that
`/_adovasio-shared/assets/images/adovasio-circle.png` returns a transparent PNG
before updating the consumers. The existing alias, revalidation policy and self-only
resource permissions cover this path. A plain static preview without the aliases
will omit the shared resources. Keep the previous WebP paths for older clients.

Copy the original `01-Web/adovasio-circle.png` into Dashboard’s `assets/images/`.
Copy `01-Web/favicon.ico` to each document root. Use the supplied PNG-Icons
`icon-32.png` and `apple-touch-icon.png` under `/icons/` on consumers. Dashboard
keeps the compatibility names `assets/images/favicon-32.png` and
`assets/images/apple-touch-icon-180.png`. For Cloud, refresh the complete PNG set,
update the manifest icon URLs and rebuild from the base template. Convert uses
`apps/web/public` and Next metadata in `src/app/layout.tsx`. Bump the icon query
version on each site. The standalone restricted page needs updated inline PNG
data and a check with `node tests/verify-restricted.mjs` before release.

Revalidate HTML, shared files and old favicon cache entries at the edge. Check the
actual tab request in a new browser profile, including a nested page and a 404.
Keep the footer stylesheet and script URLs stable for existing SSI clients.
