# Phillis Touch Beauty Studio: booking website

A booking-first website for Phillis Touch Beauty Studio (nails & beauty, Ghana).
It is built with plain HTML, CSS and JavaScript (ES modules), with no build step.
Supabase stores the data. The site deploys to Vercel as static files.

| Page | Purpose |
|---|---|
| `index.html` | Home: hero, signature services, short about, gallery, contact |
| `services.html` | Forwards to the booking page (kept so old shared links still work) |
| `booking.html` | Booking, and the full price list (step 1 shows every service and price) |
| `admin/` | Studio dashboard: bookings, approvals, calendar, hours, blocked dates, prices |

---

## Design approach
- **Mobile-first.** The base CSS is the phone design. `css/responsive.css` only adds layout for larger screens (`min-width` 560 / 700 / 961 / 1200px).
- **Swipe, don't stack.** Every row of cards is a swipe slider: services, gallery, values, contact, the booking service options and the dashboard stats. It snaps one card at a time, with a counter, progress line and arrows. On desktop you can also drag with the mouse.
  - Markup: `<div class="slider" data-slider data-label="…"><div class="slider-track">…cards…</div></div>` (logic in `js/slider.js`).
  - `slider--until-md` / `slider--until-lg` rows become a grid once every card fits (booking options from tablet, values/contact/stats on desktop).

## 1. Run it locally

ES modules need a web server, so double-clicking the files won't work:

```bash
cd "PHYLIS TOUCH"
python3 -m http.server 5173
# open http://localhost:5173
```

Until Supabase is connected the site runs in **preview mode**:
- A banner says so on the booking page and the dashboard.
- Bookings are saved **only in that browser** and get `DEMO-` references.
- The booking page uses sample hours from `js/config.js → demoSettings`. These are placeholders, not the studio's real hours.
- `admin/` opens without a login and shows only that browser's demo bookings.

## 2. Go live with Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. **SQL Editor → New query**: paste all of `supabase/schema.sql` and run it.
   This creates the tables, Row Level Security, booking functions and the
   private `booking-references` storage bucket, and seeds every service
   and price.
3. **Authentication → Users → Add user**: create the owner's login (email + password).
4. Make that user an admin (SQL Editor):
   ```sql
   insert into public.admin_users (user_id, role)
   select id, 'owner' from auth.users where email = 'OWNER_EMAIL_HERE';
   ```
5. **Project Settings → API**: copy the *Project URL* and the *anon / publishable* key into `js/config.js`:
   ```js
   supabaseUrl: 'https://xxxx.supabase.co',
   supabaseAnonKey: 'eyJ...',
   ```
   ⚠️ Never put the `service_role` key in the website. The anon key is safe to publish because the database is protected by RLS.
6. Open `/admin`, sign in, go to **Availability**, and set:
   - working hours for each day
   - **default appointment length** (required)
   - slot interval, buffer, minimum notice, how far ahead people can book
   - whether new bookings need your approval

   **Online booking stays closed until working hours and the default length are set.**
   Until then, customers see an "Online booking opens soon" message with a WhatsApp button.
7. Optionally, set durations for individual services under **Services & prices**.
   Leave a duration empty to use the default length.

### Deposits (50% to secure a date)
- A new booking is a **request that holds the time**. The deposit is a percentage (default 50%) of the **lowest** estimate. It's shown on the review step and the confirmation screen, with MoMo payment steps and a WhatsApp button for sending proof.
- When the money arrives, open the booking in the dashboard and press **Mark deposit paid**. That confirms the date.
- An unpaid request releases its time after the hold period (default 12 hours). It then shows as *Expired (unpaid)*.
- Change the percentage and the hold time in **Availability**. Set the percentage to 0 to turn deposits off.

### How double bookings are prevented
- The browser only *suggests* free times. The `create_booking()` database function re-checks everything:
  - opening hours and slot alignment
  - blocked dates
  - minimum notice and the booking window
  - service validity, prices and duration (computed from the database, never from the browser)
  - overlap with other pending or confirmed bookings, including the buffer
- Bookings for a date are serialised with a transaction lock.
- A Postgres **exclusion constraint** (`bookings_no_overlap`) makes it impossible for two active bookings to overlap, even if the dashboard re-activates an old booking.
- If someone takes the slot first, the customer goes back to the time step with fresh availability.

### Security model
- Public visitors can **read** services, settings, hours and blocked dates.
- Public visitors can **create** bookings only through `create_booking()`.
- Public visitors can see busy times only through `get_busy_ranges()`, which returns no names, phones or services.
- `bookings` and `customers` can only be read or changed by users in `admin_users`.
- Reference images go to a private bucket. Only admins can view them, through short-lived signed links.
- Light anti-spam: a hidden honeypot field, and a limit of 3 upcoming active bookings per phone number.

## 3. Deploy to Vercel
Import the folder or repository into Vercel. There is no build command; the output directory is the project root.
`vercel.json` adds clean URLs and security headers, and stops search engines indexing `/admin`.

## 4. Things the studio needs to provide
| Item | Where |
|---|---|
| MoMo number, account name & network (for deposits) | `js/config.js → studio.momo` (until set, customers are told the MoMo details come on WhatsApp) |
| Studio address & Google Maps link | `js/config.js → studio.location` (shows "Ghana" + "address coming soon" until set) |
| Working hours, appointment lengths, booking rules | Dashboard → Availability |
| Service durations (optional) | Dashboard → Services & prices |
| Remaining campaign photos | see below |

Prices are kept exactly as on the price list. Where a price is a range or "and above", the site shows the range or starting price, never the maximum. It also says the final price is confirmed by the studio.

## 5. Images
| Source | Files |
|---|---|
| **Studio's own work, from Instagram @phillis_touch** | `service-gel`, `service-acrylic`, `service-french`, `service-ombre`, `service-chrome`, `hero-campaign`, `service-manicure`, `about-still-life` (now shown in the gallery), `gallery-french`, `gallery-art`, `gallery-chrome` |
| Still waiting for a photo (on-brand placeholder shows) | `service-3d-art`, `service-pedicure`, `service-refill` |

- The Instagram photos were taken from the public profile's 640px thumbnails. They were cropped to the nails and gently upscaled, so they look slightly soft on large screens. **Swap in the original full-resolution photos from the studio's phone, keeping the same filenames.**
- The gallery shows **real studio work only**. Any gallery slot without a photo (`gallery-ombre`, `gallery-3d-art`, `gallery-rhinestones`, `gallery-manicure`, `gallery-pedicure`) hides itself, and appears automatically once the file is added to `public/images/`.
- To fill the remaining service slots, use real photos (best) or generate them: `bash scripts/generate-images.sh service-pedicure` (needs Higgsfield credits). Check every generated image for hand and nail accuracy.
- Add `?slots=1` to any page URL to see each empty slot's filename.

## 6. Where things live
```
js/config.js        Supabase keys, contact details, location, demo hours
js/services.js      Price list (fallback + seed source), price formatting, home-page cards
js/availability.js  Calendar + slot generation (mirrors server rules)
js/supabase.js      Data layer: live Supabase or local demo
js/booking.js       Booking flow
js/main.js          Home + services pages
js/slider.js        Swipe slider used by every card row
js/admin.js         Dashboard
supabase/schema.sql Database, RLS, functions, storage, seed data
css/                styles · animations · booking · admin · responsive
public/brand/       Logo files (transparent PNGs made from the supplied logo)
```

## Studio or home service

Customers choose **At the studio** or **Home service** on step 1. Home service asks for the area/address (and an optional landmark).
The travel fee depends on the location, so the site never shows an amount: it says "+ travel fee", and the studio quotes it on WhatsApp.
The deposit is still a % of the lowest service price (the travel fee is not included).
Turn home service on or off in the dashboard → Availability → *Offer home visits*.
After updating, re-run `supabase/schema.sql` in Supabase (it adds `visit_type`, `home_address`, `home_landmark`, `home_service_enabled`).
