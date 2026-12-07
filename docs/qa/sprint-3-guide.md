# Sprint 3 · Tests and QA guide (S3.7)

Test site: https://dhagabook-web.vercel.app (fake data only). Sign up with a made-up address; a new team starts with sizes, colours and categories already filled in.
If sign-ups are refused with "Too many attempts", wait one minute.

## BC1 · Create a design with 3 sizes × 4 colours (S3-TC-01, S3-TC-02, S3-UAT-01)
1. Products, **New design**. Design number `K-100`, name "Cotton Kurta", MRP 799, category Female.
2. Pick sizes S, M, L and colours Red, Blue, Black, White. The page says "This creates 12 variants".
3. **Create design**. The design page lists 12 variants, each with its own SKU (for example `K100-M-BLUE`) and a 13-digit barcode starting with 2. All SKUs and barcodes differ.
4. Create `k-100` again. Expected: "That design number already exists". Change one variant's SKU to another variant's SKU: refused.
5. A second team can use `K-100` without any problem.

## BC2 · Photos (S3-TC-03, S3-UAT-01)
1. On the design page press **Add photos** and choose a large photo (several MB is fine, from a phone too). Up to 8 photos per design.
2. The photo appears, and on the Products grid the design shows its photo. Open the photo link in a new tab: it is a small WebP file, not the original.
3. Remove a photo with **Remove**.
4. Limits: the browser shrinks every photo before upload (a server request cannot exceed 4.5 MB on the test hosting). The original full-size file is **not** kept.

## BC3 · Import 5,000 products (S3-TC-05)
1. Products, **Import**, **Download a template**. Fill it, or generate 5,000 rows; names for category, sizes and colours must match your Settings.
2. Choose the file. Progress counts up in steps of 500. At the end: "N new, M updated, K variants added, X rows skipped" and a table of the skipped rows with the row number and the reason (for example `Unknown colour "Purple"`).
3. Import the same file again: nothing new is created (no duplicates).

## BC4 · Find things fast (S3-TC-04, S3-UAT-02)
1. In Products type `kur`. One search runs when you pause typing; results show only matches on design number or name.
2. Filter by category and by colour. Switch between photo grid and list view. **Load more** adds the next 50.
3. Staff users see the list but have no New design or Import buttons.

## BC5 · Labels (S3-TC-06, S3-UAT-01)
1. On a design page tick some variants (or **Select all**), press **Print N labels**.
2. Choose Piece 38 × 38 mm or Bundle 75 × 50 mm, Barcode or QR, a price list, and copies each. Every label shows design, size, colour, barcode and price (and the price code of the list if it has one).
3. Press **Print**: the browser prints only the labels, one per page, at their real size. Check that all text fits.

## BC6 · Price lists
1. Price lists, add "Wholesale" with label code `WS`. Open it, enter a design number and a price, **Set price**.
2. Print labels for that design with the Wholesale list: the price is the list price and `WS` is printed.

## Automated coverage
| Id | Where | CI job |
|---|---|---|
| S3-AT-01 | apps/api/src/products.int.test.ts (CRUD, cursor pagination over 5,000, search, filters, permissions) | integration |
| S3-AT-02 | same file, "at most 3 database queries" | integration |
| S3-AT-03 | same file, images (WebP, signed URLs, limits) | integration |
| S3-AT-04 | e2e/tests/catalog.spec.ts (skeleton, one search request, load more, matrix, labels fit, axe) | Playwright |
| S3-AT-06 | products.int.test.ts, import of 5,000 rows with per-row errors | integration |
| EAN-13 | packages/shared/src/ean.test.ts | unit |

## Known gaps (carried forward)
- S3-AT-05 Lighthouse budget: moved to Sprint 8 (performance pass), where it runs against a stable build.
- Original photos are not archived and AVIF is not produced yet (test hosting limit and no object storage). Both arrive with object storage and a worker queue in Sprint 8.
- The list is paged 50 at a time with Load more rather than an infinite virtual list; revisit if real catalogues need it.
- Import reads CSV only; Excel files are saved as CSV first.
- Price lists are not yet attached to customers (customers arrive in Sprint 4) and the bundle/set label content arrives with bundles in Sprint 5.
