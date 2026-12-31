# LeadFlow — Lead Management

LeadFlow is a JustConnect product by Impactvibes Pvt Ltd. It is a multi-business lead management app (MongoDB, Express, React, Node.js). Each business gets its own
team, leads, customers, product catalog and quotations. ImpactVibes uses it with the **JustConnect**
catalog: agents pick plans from product cards (WhatsApp, Cloud Telephony, SMS, RCS, AI Voice Bots,
OBD and more) and the quote, with GST, is worked out for them.

## Roles

| Role | Sees and does |
| --- | --- |
| **Super Admin** | Every business. Creates businesses, sets each one's plan, limits, features and access rules, branding, the GST lookup provider, the address password emails come from and the defaults for new businesses. Can open any business and work inside it. |
| **Business Admin** | Everything in their business: team, settings, lead stages, catalog and prices, reports, every lead and customer. |
| **Operational Manager** | Add and manage their own Agents / Employees, see their team's leads and customers, and approve or reject team discounts. Multiple managers are supported within a business. |
| **Admin** | Works every lead and customer, assigns leads, adds Agents. |
| **Agent** | Creates and works their own leads and customers. The Business Admin can let Agents see all leads, edit prices or export. |

## What is in it

- **Reporting teams**: add Operational Managers in **Team**, then use **Add member** on a manager's card. Choose **New account** to create a login, or **Existing agent** to assign an active Agent / Employee who already has an account. The Business Admin also has an **Add existing agent** shortcut in Team. Existing agents keep their email, password and leads, and assigning them uses no extra seat. The Business Admin can transfer employees between managers; pending discount requests follow the employee. Existing unassigned Agents keep working and can also be assigned from **Team → Edit**. Move a manager's members before deactivating or changing that manager's role.
- **Mobile number and email ID are mandatory** for everyone in a team, and for a new business's first Business Admin. An Indian number is 10 digits (0, 91 or +91 in front is taken off); another country's starts with + and its code. Who has no number yet, from before it was mandatory, gets **Complete your profile** when they open LeadFlow and goes on once it is saved. Team shows **Add number** for them. The rule is one file, kept the same on both sides: `server/src/lib/phone.js` and `client/src/lib/phone.js`.
- **My profile** (a person's own name at the top right): their photo, name, mobile number and email ID. A new email ID needs their current password, and is what they sign in with from then on.
- **Photos**: a person adds their own in **My profile**; the Business Admin and managers add one for a member in **Team** (pencil, or **Add member**). The browser cuts it to a square of 512 dots before it is sent. A photo added in LeadFlow is shown before the one from HRMS (below), which comes back when it is removed.
- **Change a member's email or delete a member**: in **Team**, the pencil opens the member, whose **Email ID** can be changed (the new one must be free; they sign in with it from then on, and an open session keeps working). The bin, or **Delete member** in the same window, deletes them: choose who takes over their open leads and customers (their own manager is suggested, or *No one*), and for an Operational Manager, which manager their Agents / Employees move to. A deleted member cannot sign in, frees their seat and email, and disappears from Team and every list; their name stays on past lead history and on won and lost leads, and each moved lead notes the change. Nobody deletes themself or the only active Business Admin; an Operational Manager deletes only their own agents and hands work only within their team. The Super Admin can do the same from **Businesses → Manage → Team**. To stop someone signing in for a while instead, switch **Account active** off.
- **Discount approval before quotation**: line discounts, total discounts, reduced catalog prices and negotiated plan rates automatically enter **Discount approvals** when saved. Under **Customer rates**, enter the final wallet/message/calling rate next to its read-only standard rate; the saving is calculated automatically (for example ₹1 → ₹0.95/message shows 5% off). Usage rates are separate from the monthly plan rental, and support fractions of a paise. Plan and total discounts still support % and ₹. The reporting Operational Manager or Business Admin approves or rejects a member's request; managers' own requests go to the Business Admin. Business Admin discounts record their authorisation immediately. Rejection requires a reason. Until approval, the server blocks quotation creation, preview, finalisation, PDF download, WhatsApp quotation sharing and moving into quotation/later stages. Changing approved pricing requires approval again, even if quotation approval is switched off. Decisions are recorded in lead activity.

- **Dashboard**: pick **Today**, **7 days**, **This month** or **This year** (remembered on each browser). Four headline numbers — new leads, orders won (value, count, average), open pipeline and win rate — each with the same figure for the span before ("Last month, same days: …"). Below: new leads and orders won side by side over time (hover for the day's won value, or switch to a table), open leads by stage, **Team performance** (everyone, or just Agents, Operational Managers or Admins: open leads, pipeline value, new leads, orders won, win rate, overdue follow-ups, last sign-in, and an *Unassigned* row), one card per **Operational Manager** with their agents added up, **Needs attention** (quotations to approve or sent back, approved ones ready to send, discount requests, overdue and today's follow-ups, leads with no owner), follow-ups, recent orders, recent leads, lead sources and most quoted products. An Agent sees only their own numbers; an Operational Manager sees themself and their team.
- **Sidebar**: light on the light theme. The business you work in and your role sit on a card at the top (the Super Admin's card switches business); the pages are grouped (Sales, Customers & catalog, Manage, and Platform for the Super Admin) and each group folds away — the browser remembers which, and a folded group keeps a dot when the open page is inside it. The JustConnect card is at the bottom. On wide screens each page is a rounded sheet that scrolls beside the sidebar; on phones and tablets the sidebar is a drawer.
- **Leads** in two kinds: *JustConnect* (built from catalog plans) and *Others* (any requirement with an estimated value). List or board view, filters, search, CSV export.
- **Deleting leads**: the Business Admin deletes any lead; Admins any lead and Agents their own, unless the Business Admin switches that off (Settings → Access rules). A deleted lead disappears from the business and waits in the Super Admin's **Deleted leads**, which shows who deleted it and why; the Super Admin restores it or deletes it permanently.
- **Stages**: Identified → Product demo → Quotation → Approval pending → Approval received → Order closed. Order closed is the "won" stage. Lost is separate and needs a reason. Business Admins can rename, recolour, reorder and add stages. Moving a lead (a click on its stage, **Mark won**, or a drop on the board) asks first: going forward, each stage left behind (the current one and any skipped) must be ticked as done; an optional note is saved with the move in the lead's history.
- **Customers** with full business, GST, contact and address details. Typing a GSTIN checks it and fills the business name, PAN, GST status and address (see GST auto-fill). Whatever an agent saves, the Business Admin sees.
- **Follow-ups**: overdue, today and upcoming lists, with call, WhatsApp and email buttons and "log and plan next".
- **Quotations**: a printable A4 quotation for every lead (Print → Save as PDF), using the business's address, bank information and terms.
- **Catalog editor**: every product card, plan, price, rate line, one-time cost and add-on can be edited, duplicated, hidden or reordered. "Load the JustConnect catalog" restores the standard cards.
- **Reports**: stage funnel, monthly leads and won value, team performance, products, lead sources and lost reasons for any period.
- **Light and dark mode**: the sun/moon button on the sign-in page and in the top bar. Each browser remembers its own choice. Quotations always print on white.

Old quotes keep the prices they were made with, even if the catalog changes later.

## Run it on your computer

1. Install everything from this folder:

   ```powershell
   npm.cmd install
   ```

2. Copy `server/.env.example` to `server/.env` and fill it in (see the table below and the MongoDB steps).
3. Check the database connection, then start the app:

   ```powershell
   npm.cmd run db:check
   npm.cmd run dev
   ```

The deployed app opens at **https://leadflow-app-git-main-karanbehera844-7153.vercel.app** and its API runs at https://leadflow-api-z5do.onrender.com/api/v1.

### `server/.env`

| Setting | What to put |
| --- | --- |
| `MONGO_URI` | Your MongoDB Atlas connection string, with `/flowdesk` before the `?` (see below). |
| `JWT_SECRET` | A long random string. Changing it signs everyone out. |
| `SETUP_KEY` | A one-time key, used only to create the first Super Admin. |
| `CLIENT_URL` | Where the screens run: `https://leadflow-app-git-main-karanbehera844-7153.vercel.app`. Separate multiple allowed origins with commas. |
| `PORT` | API port, `5051` by default. |
| `SECRETS_KEY` | Optional. Encrypts the GST provider key and each business's WhatsApp and Brevo keys in the database, and signs quotation links; defaults to `JWT_SECRET`, so without it a new `JWT_SECRET` means entering those keys again. |
| `WHATSAPP_API_URL` | Optional. The JustConnect WhatsApp business API; `https://api-chat.justconnect.biz/api/v1` by default (the WABA server on AWS since 10 Dec 2026). |
| `PUBLIC_API_URL` | Optional. This API's public address (for example `https://leadflow-api-z5do.onrender.com`), used in quotation links sent in WhatsApp templates, for an uploaded logo in emails and as the address Brevo reports email deliveries to. Without it the address the request came in on is used (on Render, the service's own). |
| `BREVO_API_URL` | Optional, for tests. Another address for Brevo's API; `https://api.brevo.com/v3` by default. |

If the screens are served from somewhere other than the default, set `VITE_API_URL` (for example `https://api.yourdomain.com/api/v1`) when building the client.

## Connect a real MongoDB (Atlas)

1. Sign in at [cloud.mongodb.com](https://cloud.mongodb.com) and create a cluster in the **Mumbai (ap-south-1)** region. M0 is free for trying; use M10 or higher for real use (backups, more storage).
2. **Security → Database Access → Add new database user.** Pick a username and a strong password, with "Read and write to any database".
3. **Security → Network Access → Add IP address.** Add your computer's IP and your server's IP. `0.0.0.0/0` (anywhere) is only for quick testing.
4. **Database → Connect → Drivers.** Copy the string. It looks like
   `mongodb+srv://USER:PASSWORD@cluster0.abcde.mongodb.net/?retryWrites=true&w=majority`
5. Put it in `server/.env` as `MONGO_URI`, with the database name added before the `?`:

   ```
   MONGO_URI=mongodb+srv://USER:PASSWORD@cluster0.abcde.mongodb.net/flowdesk?retryWrites=true&w=majority
   ```

   If the password contains `@ : / ? # %`, write them as `%40 %3A %2F %3F %23 %25`.
6. Run `npm.cmd run db:check`. It says which database it reached, or what is wrong. Then restart the server.
7. A new database is empty, so continue with **First sign-in** below. To copy an existing local database instead, install the MongoDB Database Tools and run:

   ```powershell
   mongodump --uri "mongodb://127.0.0.1:27017/flowdesk"
   mongorestore --uri "mongodb+srv://USER:PASSWORD@cluster0.abcde.mongodb.net" dump
   ```

The Super Admin's **Platform settings → System & database** page shows which database the app is using. The overview warns while it is still a local one.

## First sign-in

1. Open the app. On an empty database the sign-in screen offers **Create the Super Admin**; enter your details and the `SETUP_KEY` from `server/.env`. This works only once.
2. As Super Admin, go to **Businesses → New business**, name it ImpactVibes, choose **JustConnect catalog** as the starting point, and create its Business Admin (a password is generated for you to share).
3. The Business Admin signs in, checks **Settings** (business profile, GSTIN), **Quotation design** (bank account, terms) and adds Admins and Agents under **Team**.

**Forgot a password?** **Forgot password?** on the sign-in page emails a link to choose a new one (see [Password emails](#password-emails)). Without email, a Business Admin can set a new password under **Team → edit** for anyone in the business, an Admin for Agents, and the Super Admin from **Businesses → Manage → Team**.

When nothing else is possible, for example for the only Super Admin, run this in this folder. It asks for the new password and changes it in the database that `MONGO_URI` points to:

```powershell
npm.cmd run reset-password -- you@example.com
```

## GST auto-fill

Without a provider, the app still checks every GSTIN (check digit, state code, PAN) and fills details from customers already saved. To fill name and address for new GSTINs, the Super Admin connects a GST data provider under **Platform settings → GST lookup**:

- **Cashfree GSTIN verification**: enter the client ID and secret from the Cashfree dashboard.
- **Other provider (URL)**: any service that answers in the GST portal's format (`lgnm`, `tradeNam`, `pradr`, …). Put `{gstin}` in the URL where the number goes and `{key}` where the API key goes.

**Mobile and email from GST**: the government's public GST data has no phone or email, but some paid services (a "GST advanced" or "GST to contact" API) return the numbers and email the business registered with GST. Connect one as **Other provider (URL)**: whenever its reply carries them (`mobile`, `email`, `contact_details…`, lists included; masked values are skipped), the customer form fills an empty **Mobile** with the first number, adds the rest under **Business numbers** (labelled "From GST") and fills an empty **Email**. Check with the service that its data is collected with consent.

Use **Test** to see the provider's reply before saving. Keys are stored encrypted, and replies are kept for 30 days (changeable) so repeat lookups cost nothing. Business users never see which provider is used.

## Quotations

After a lead's demo, its owner prepares the quotation: from the lead (**Create quotation**, or by moving it to the Quotation stage), which opens the quotation studio with the words on the left and the PDF beside them, updating as they type.

1. **Draft**: the Agent writes the subject, introduction, notes, validity, payment details and terms over the lead's quote lines. Changes save by themselves; every preview page says DRAFT.
2. **Send for approval**: it goes to the Business Admin (the sidebar's **Quotations** shows a count), and the lead moves to *Approval pending*.
3. The Business Admin **approves** it, or **sends it back** with a note the Agent sees. Approval freezes what the quotation says, moves the lead to *Approval received*, and only then can anyone **download the PDF**.
4. **Make changes** (or changing the quote lines) starts the next revision (QT-0007-R1) as a draft; earlier approved versions stay downloadable.

The Business Admin designs the PDF in **Quotation design** (also under Settings): layout (ten: Modern, Classic, Minimal, Banner, Corporate, Elegant, Side stripe, Boxed, Letterhead, Soft — each with its own header, table head and total, not just another colour), colour, paper, logo, signature and stamp images, what the header, customer block and table show, CGST + SGST or IGST, amount in words, bank information, terms, signatory, footer, page numbers, and **quotation approval** (below). The PDF is made on the server (pdfkit, Inter font in `server/src/assets/fonts`, SIL Open Font License), so the approval rule can't be skipped.

**Quotation approval can be switched off and on at any time** by the Business Admin or the Super Admin, at the top of **Quotations** (also in **Quotation design** and **Settings → Catalog & quotations**). While it is on, choose whose quotations need it: *Agents and Operational Managers*, or *Agents only*. While it is off, everyone finalises their own quotations: **Finalise** freezes the quotation and opens the PDF, WhatsApp and email just as an approval does. A quotation that was already waiting can still be approved by the Business Admin, or finalised by the person who prepared it. **Discount approval is separate and never changes with this switch**: a discount that needs approval blocks the quotation as before.

**Bank information** is a box of its own under the totals, on every quotation:

- *How the customer pays*: payment mode, payment terms and validity. A business starts with Prepaid, 100% advance payment and 1 Year. A quotation can have its own (**Use different payment details for this quotation**).
- *The bank account*: account name, bank, branch, account number, IFSC code, account type and UPI ID, plus any other details as free text. It is the same on all quotations and only the Business Admin (or the Super Admin) changes it, in **Quotation design** or from a quotation's page with **Edit for all quotations**. Account number, IFSC code and UPI ID are checked before saving.

**Terms & conditions** follow it, beside the signature. **Use ready terms** fills in a standard set to change as needed; a quotation can use its own. An approved quotation keeps the payment details, account and terms it was approved with, whatever the business changes later.

Test quotations with `npm run test:quotation` in `server/` (a local MongoDB on port 27029).

## WhatsApp

A business sends WhatsApp from LeadFlow through its JustConnect WhatsApp account (the Super Admin switches the **WhatsApp** feature per business; it is on by default).

1. In the WhatsApp app, **Integrations → API keys**: make a key with *Add and update customers*, *Read templates* and *Send messages*, limited to the number to send from.
2. In LeadFlow, the Business Admin pastes it in **Settings → WhatsApp** and picks the **Send from** number. The key is stored encrypted and never shown again.
3. Whoever may change a lead sees **WhatsApp** on it, with three tabs: **Message**, **Template** (an approved template with its blanks filled in) and **Quotation** (only once the quotation is approved; a draft or one waiting for approval says so). **Send to** has three separate choices. **Customer** lists every number saved on the customer (WhatsApp, mobile, alternate and the **Business numbers** added in the customer form). **Team member** lists everyone active in the team, with their photo and number: the person's own manager first, then their own members, the Business Admin, the managers and the Agents (someone without a mobile number is shown but can't be picked), with a search box in a larger team. **Other number** takes one typed in. A team message is noted on the lead with the person's name and role. An approved quotation also has **WhatsApp** on its card and **Send on WhatsApp** in the studio. Once sent, the window shows a green tick with what went, to which number, from which, and when.

WhatsApp allows free messages and the PDF only within 24 hours after the customer last messaged the number. After that the window switches to templates; for a quotation, a template with a **Document** heading carries the PDF through a signed link that works for 7 days (`/api/v1/shared/quotations/…`). Templates are made in the WhatsApp app and appear in LeadFlow once approved, only for the number they were made for (a template of another WhatsApp account is never offered). The Template tab also lists templates with a Document heading, which send the approved quotation PDF.

**Template values.** Each blank ({{1}}, {{2}}…) gets a **Fill from** choice — customer name, customer's company, requirement, lead number, quotation number, product, quantity, unit price, total, quotation date, validity date, our brand (the WhatsApp number's name), business name, my name, my phone, lead owner, today, or a typed value — and its value is filled from the lead; it can still be edited before sending. LeadFlow guesses each blank from the words around it ("Dear {{1}}" → customer name, "Unit Price: ₹{{7}}" → unit price without a second ₹, a blank under "Best Regards," → my name). The Business Admin or a manager can **Save for the team**, so everyone gets the same choices for that template on every lead (`Business.whatsappTemplateFields`). Values go on one line, as WhatsApp requires. Each send adds the customer in the WhatsApp app (tagged *LeadFlow*) and notes it in the lead's history; replies arrive in the WhatsApp app's Inbox.

## Email

A business sends email from LeadFlow through its own Brevo account (brevo.com). The Super Admin switches the **Email** feature per business; it is on by default.

1. In Brevo, under **Senders, domains, IPs**: authenticate the business's domain, then add each address emails will come from. Gmail and Yahoo addresses do not work as senders.
2. In Brevo, **SMTP & API → API keys & MCP**: generate an API key. It starts with `xkeysib-`; the SMTP key is a different one. A *Restricted* key needs Transactional email **All** and Webhooks **Read/write**. Under **Security → Authorized IPs**, leave blocking for API keys off, or Brevo refuses LeadFlow's server.
3. In LeadFlow, the Business Admin pastes the key in **Settings → Email** with the From name and address, then sends a test email. More From addresses (up to 10) are added there too. The key is stored encrypted and never shown again.
4. Whoever may change a lead sees **Email** on it, on its approved quotation, in the quotation studio (**Send by email**) and in Follow-ups; customers have it too. One email goes to up to 10 people (To and Cc), with up to 5 files (4 MB each, 10 MB together) and the approved quotation's PDF. A draft, or a quotation waiting for approval, cannot be attached.

**Templates.** Five are ready (Introduction, Quotation, Follow-up, Demo invitation, Thank you for the order). The Business Admin changes them or adds others in Settings → Email. Blanks such as `{contact}`, `{requirement}`, `{quotation}` and `{total}` fill from the lead; an email with a blank still open cannot be sent.

**New lead email.** When someone adds a lead, LeadFlow sends its details by itself, in one email, to:

- who created the lead, and who it is assigned to;
- their Operational Manager (**Team** → edit the Agent → *Reports to Operational Manager*);
- every Business Admin.

The Business Admin switches each of the three on or off in **Settings → Email → New lead email**, and can see an example there. **CC** in the same place adds up to 10 more people, from the team or outside it, who get a copy of every new lead email; a team member's CC follows a change of their email and ends when they are switched off or deleted. It goes to the address each person signs in with, so that has to be a real mailbox. It has the customer, requirement, value, quote lines, follow-up and a button that opens the lead. The lead is saved first: the email never holds it up. When Brevo is busy it is tried twice more; the lead's history says who got it, or why it did not go. Brevo counts one email per person.

**Logo.** Settings → Email → Logo puts the business's logo on top of every email, in one of two ways:

- *The web address of the logo on the business's own website* (a PNG or JPEG). Mail apps load it from there, so it works at once and from any LeadFlow server. Keep the file on the website: emails already sent show it too. A dark logo on a clear background is hard to read in a phone's dark mode.
- *A picture*: a PNG, JPEG, WebP or SVG up to 5 MB, or the logo already on the quotations. LeadFlow puts it on white, cuts off the empty space around it and makes it the right size. Mail apps load it from the live LeadFlow server (`/api/v1/shared/email-logo/…`), which writes its own address into the database when it starts; until then emails go without it. On Render's free plan that server sleeps when nobody uses LeadFlow and needs about 20 seconds to wake, which a mail app may not wait for.

The round picture beside the sender's name is not part of the email: the mail service chooses it.

**Replies** go to the person who sent the email (the address they sign in with) or to the From address, as the Business Admin chooses. They arrive in that mailbox, not in LeadFlow.

**Delivery.** Every email is kept with its lead or customer and shows whether it was delivered, opened or clicked, or why it did not arrive; an address it did not reach also gets a line in the lead's history. On a public https address (Render) LeadFlow asks Brevo by itself to report to `/api/v1/shared/email-events/…`; on your own computer it asks Brevo when someone opens the email in LeadFlow. When Brevo does not answer during sending, the email shows *Not confirmed*, and the same window never sends it twice.

### Password emails

**Forgot password?** on the sign-in page works like in the WhatsApp app: the person types the email they sign in with, gets a link, and chooses a new password.

- The link works once, for 30 minutes. Asking again ends the older one, and so does a change of the person's password or email. Only a hash of the link is kept.
- The new password has 8 to 64 characters, with an uppercase letter, a lowercase letter, a number and a special character. Saving it signs the person out on every device.
- The page says the same whether the email has an account or not. One address can be asked for three times in half an hour.
- The link opens the site it was asked from. A server on a public https address never makes a link to `localhost`.

**Who sends it.** The Super Admin chooses one address for everyone in **Platform settings → Password emails**, and can send themselves a test there. Until then each business's own connected email sends the links of its people, and nobody else gets one: not the Super Admin, and not the people of a business without email. Choose an address of your own company, because whoever can open its Brevo account can read the links. While no business has connected email, the sign-in page tells people to ask their Business Admin.

Test all this with `npm run test:email`, `npm run test:new-lead` and `npm run test:password` in `server/`: they need a local MongoDB on port 27029, use a stand-in for Brevo and send nothing.

## HRMS

HRMS (JustConnect HR) can show each employee's leads, follow-ups, quotations, customers and activity on their page there. HRMS reads them from here. In return it gives the team its profile photos, and nothing else.

1. The Business Admin opens **Settings → HRMS** and presses **Create key**. The key is shown once; only a hash of it is kept.
2. In HRMS: **Setup & Configuration → Integrations & API → LeadFlow → Connect**, paste the key, and check in **People** which employee each person here is.

**Profile photos.** Everyone HRMS matched with an employee shows the photo they have there: in the top bar, Team, the dashboard and wherever a person has a circle. The Business Admin can be the owner of HRMS, who has a photo there too. HRMS sends a photo after connecting and whenever it changes; people without one keep their initials. A photo added in LeadFlow itself is shown instead, and the one from HRMS stays kept under it. Photos are in the `memberphotos` collection and are shown from `/shared/photo/:link`, an address that cannot be guessed and is new with every photo.

The key reads its own business and sends those photos; it can change nothing else (`server/src/routes/hrms.js`). **Make a new key** and **Remove key** stop the old one straight away, and **Remove key** takes the photos from HRMS away too; the ones added in LeadFlow stay.

Test it with `npm run test:hrms` in `server/`, and photos, mandatory details and the team contacts with `npm run test:profile` (a local MongoDB on port 27029).

## API

All routes are under `/api/v1`. Every call except sign-in needs `Authorization: Bearer <token>`; the Super Admin picks a business with the `X-Business-Id` header.

| Area | Routes |
| --- | --- |
| Sign-in | `POST /auth/login`, `GET /auth/setup-status`, `POST /auth/bootstrap`, `GET·PATCH /auth/me` (a new `email` takes `currentPassword`), `PUT·DELETE /auth/me/photo` (the picture itself, up to 5 MB), `POST /auth/password`; forgotten password, no sign-in: `POST /auth/forgot-password`, `POST /auth/reset-password/check`, `POST /auth/reset-password` |
| Platform (Super Admin) | `GET·PATCH /platform`, `POST /platform/gst-test`, `GET·PUT /platform/password-email`, `POST /platform/password-email/test`, `GET·POST /businesses`, `GET·PATCH /businesses/:id` |
| Business | `GET·PATCH /settings`, `GET·POST /users`, `PATCH·DELETE /users/:id` (`email` changes the sign-in; DELETE takes `moveTo` and, for a manager, `moveTeamTo`), `PUT·DELETE /users/:id/photo`, `GET /users/:id/handover` |
| Catalog | `GET /catalog`, `POST /catalog/products`, `PUT·PATCH·DELETE /catalog/products/:id`, `POST /catalog/reorder`, `POST /catalog/template` |
| Customers | `GET·POST /customers`, `GET·PATCH·DELETE /customers/:id`, `GET /gst/:gstin` |
| Leads | `GET·POST /leads`, `GET /leads/export`, `GET·PATCH·DELETE /leads/:id`, `POST /leads/:id/activities` |
| Deleted leads (Super Admin) | `GET /deleted-leads`, `GET /deleted-leads/count`, `GET /deleted-leads/:id`, `POST /deleted-leads/restore`, `POST /deleted-leads/purge` |
| WhatsApp | `GET·PATCH·DELETE /whatsapp`, `POST /whatsapp/connect`, `POST /whatsapp/check`, `GET /whatsapp/templates`, `PUT /whatsapp/templates/:templateId/fields`, `GET /whatsapp/team`, `POST /whatsapp/lead/:id/send` (`teamMember` sends to anyone active in the team); no sign-in: `GET /shared/quotations/:token` |
| Email | `GET·PATCH·DELETE /email`, `POST /email/connect`, `POST /email/check`, `GET /email/senders`, `PUT /email/templates`, `PUT·DELETE /email/logo`, `POST /email/test`, `POST /email/lead/:id/send`, `POST /email/customer/:id/send`, `GET /email/messages/:id` (`?check=1` asks Brevo what happened), `GET /email/customer/:id`, `GET /email/new-lead` (an example of the new lead email); no sign-in: `POST /shared/email-events/:business/:token`, `GET /shared/email-logo/:id.png` |
| HRMS | `GET·POST·DELETE /hrms/key` (Business Admin). With that key instead of a sign-in: `GET /hrms/me`, `GET /hrms/members`, `GET /hrms/members/:id`, `GET /hrms/members/:id/leads·follow-ups·quotations·customers·activity`, `GET /hrms/members/:id/leads/:leadId`, `PUT·DELETE /hrms/members/:id/photo` (`?version=`), `DELETE /hrms/photos`; no sign-in: `GET /shared/photo/:link` |
| Quotations | `GET /quotations`, `GET /quotations/summary`, `POST·PATCH /quotations/lead/:id`, `POST /quotations/lead/:id/submit·approve·changes·withdraw·revise·preview`, `GET /quotations/lead/:id/pdf`, `POST /quotations/design-preview`, `GET·PUT·DELETE /quotations/assets/:kind` |
| Dashboards | `GET /dashboard`, `GET /dashboard/reports`, `GET /dashboard/platform` |

## Folders

```
client/   React screens (Vite). src/pages = screens, src/components = shared parts, src/styles = CSS
server/   Express API. src/routes = endpoints, src/models = MongoDB models,
          src/data/justconnectCatalog.js = the standard JustConnect cards and prices
```
