# Stone Ltd Hardware — Sales & Billing

A browser-based point-of-sale and inventory MVP for Stone Ltd Hardware. It uses KES, adds 30% tax to the pre-tax subtotal, and stores business records in Supabase.

## Features

- Email/password sign-in and account creation through Supabase Auth
- Product catalog with SKU, price, opening stock, and reorder threshold
- Stock adjustments and low-stock indicators
- Cart checkout, invoice numbering, and atomic inventory deduction
- Invoice history with print-ready receipts
- Row-level security policies isolate each account's business records

## Supabase setup

1. Create a Supabase project.
2. In **Project Settings → API**, copy the project URL and public anon key. The anon key is intended for browser use; never use a `service_role` key in this app.
3. Open the Supabase SQL Editor and run [`supabase-schema.sql`](./supabase-schema.sql).
4. In **Authentication → Providers**, enable Email. Configure email confirmation and password policies for your business.
5. Serve this folder from a local web server or deploy it to HTTPS. Open `index.html`, choose **Cloud settings**, and enter the project URL and anon key.
6. Create the first account. Add inventory, then record sales from **New sale**.

The project URL and anon key are stored in this browser's local storage. Supabase authentication manages the signed-in session. Business rows are protected by database row-level security; never disable those policies.

## Important limitations

- This MVP records completed sales as **paid** but does not process payments. Connect and verify a supported payment provider before accepting card or mobile-money payments.
- Tax is currently fixed at **30%** per your instruction. Confirm the applicable tax treatment and invoice requirements with a local tax professional before issuing real invoices.
- Supabase is the cloud database and login provider; a production deployment still needs an HTTPS domain, backup/retention policy, and operational monitoring.
- The app loads Supabase JS and fonts from CDNs, so internet access is required.
