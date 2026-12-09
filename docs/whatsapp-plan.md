# WhatsApp for Dhagabook Native: plan and sprints

Modelled on the Odoo `whatsapp-community` modules (accounts, templates, queue, webhook, chats, 24-hour window, opt-out,
marketing, carousel, catalog, alerts), but only the parts a textile business needs. Every team connects its own Meta
Cloud API number (already built: connect, test, send PDF, status).

## What exists today
Connect a number (token sealed with AES-GCM), send a test, send an invoice/order PDF from the Share dialog, a status
page, a message log (`whatsapp_messages`) that stores refusals (24-hour rule).

## What is missing, in order of business value
| Sprint | Goal | Done when |
|---|---|---|
| **P1 POS variants** | One card per design in POS; tapping a design with options opens a picker (colour, size, qty) | A shop can add 3 colours of Anarkali in one go; POS shows 1 card per design |
| **W1 Foundation** | Webhook in (messages, sent/delivered/read/failed), opt-out (STOP), status ticks on the log, webhook URL + verify token shown in Settings | A reply from the phone appears in the app; tick status updates |
| **W2 Inbox** | Conversations per customer, thread view, reply, send photo/PDF/video/doc, receive media, 24-hour window banner, unread counts, link chat to the party | Staff can chat with a customer and send any attachment |
| **W3 Templates** | Create, preview, submit to Meta, sync status; variables mapped to fields; ready-made starter templates (invoice, receipt, reminder, order, dispatch, design share) | Template shows Approved and can be picked when sending |
| **W4 Automatic messages + queue** | Send queue with pacing and retries; rules in Settings: invoice confirmed, payment received, due reminders (levels), dispatched; a manual Send PDF works outside the 24-hour window through a template | Confirm an invoice and the customer gets the PDF with no click |
| **W5 Design sharing** | From Products/Bundles: pick designs, send photos + price, a catalogue PDF, or a carousel (up to 10 cards); share to one customer from the chat | Select 5 designs, send to a customer in two taps |
| **W6 Broadcast** | Audience (all, city, agent, bought category, has dues), template or showcase, estimate (count, time, tier limit), schedule, per-recipient status, report (delivered, read, replied), skips opted-out | One product to 100+ people through the queue, with a report |
| **W7 Health and hardening** | Meta tier and limits, failed list with resend, permissions, audit, load test, full e2e | 500-recipient test passes; no cross-team leaks |

## Rules of the road
- Each sprint is its own pull request: code, migration if needed, Playwright e2e on desktop and phone (axe), integration test for new routes, UI checked on 1440 and 390 px.
- Outside the 24-hour window Meta only accepts approved templates. Marketing messages are billed by Meta per message and limited by the number's tier (for example 250 new customers a day until verified). The app shows this before a broadcast.
- Queue: a table plus a worker that runs every minute (Vercel Cron). Needs a plan that allows per-minute cron; to be confirmed before W4.
- Media is stored in the team's image store and sent by link or uploaded to Meta; large PDFs are generated on the client first.
- Opt-in: a customer who replies STOP is never messaged by W4 or W6.
