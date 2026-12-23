# Menu scanner

Owners with Menu items access can use **Menu & gallery → Menu items → Scan menu**. Choose language and layout before selecting files. The first scan loads the necessary models from this site. Recognition runs locally. No external service or secret is required. Drafts are discarded on exit.

Use up to 24 upright pages in one batch, including at most 12 photos or pages that need OCR. The limits are 20 MB per file and 50 MB total. JPG, PNG, WebP and unlocked PDFs are supported. Choose two equal columns if the layout is not detected. Use image mode if embedded PDF text is incomplete. Crop difficult layouts into separate photos. A warning identifies pages skipped for poor readability.

In bilingual PDF tables with a separate translation column, the draft uses the first name. Check the source text for the second language. Inline variants with separate prices, such as Full / Half or Plain / Butter, become separate items. Where the card has no heading, enter a category before importing. For two prices with the same dish and category, add a distinguishing label or skip the duplicate.

Check all prices against the original card. Correct uncertain text, edit categories, skip unwanted items and add missing dishes. The source text is machine-read and may contain errors. Up to 500 new dishes can be reviewed together. The existing bulk import validates permissions, quotas and duplicates before saving a confirmed batch. Availability is off by default. New categories start staff-only and existing channel settings stay unchanged. Use Match photos for separate dish images.

## Runtime and verification

The scanner uses the browser distributions in vendor/menu-scan-v1. The third-party notice lists package versions and credits. The release filter allows additional files only at the scanner paths. The OCR engines and PDF runtime load on demand.

With both repositories side by side, Playwright Core and Chrome available, run node --test scripts/menu-scanner.test.cjs and node scripts/menu-scanner-browser.cjs in the frontend folder. The latter uses a disposable localhost Express fixture. The exported test also accepts the isolated catalogue API. To roll back, revert the frontend change via Git, keeping existing menu records intact.
