# MedNet Roadmap

MedNet is a patient-side web app for finding healthcare facilities in Abuja, checking which HMO plans they accept, and getting there. This file records what ships in v1.0 and what is planned next.

Figures below are counts from the live Supabase tables on 6 December 2026.

## Shipped in MVP v1.0

### Directory

- **30 listed facilities** in Abuja, including 10 in Galadimawa. 27 are verified by the MedNet team; the other 3 are marked "Unconfirmed · Call to verify".
- **7 categories:** hospitals (14), pharmacies (5), clinics (3), laboratories (3), dental (2), eye care (2) and specialist centres (1).
- **Capability-aware specialty filtering:** a hospital with an in-house eye, dental, lab or specialist department appears under that category too, with an in-house department badge. Search understands everyday words (teeth, bone, baby, glasses).

### HMO coverage

- **6 Nigerian HMOs:** Leadway Health, AVON HMO, AXA Mansard Health, Hygeia HMO, Reliance HMO and Police HMO (PHML / NHIA).
- **38 published plan tiers** with their benefit rules and limits, and 112 facility to HMO network links.
- Patients can set their HMO and plan once. The map then shows which facilities accept that plan, which accept other tiers only, and which are outside the network.

### Hours and community verification

- **Live open or closed status** in West Africa Time, worked out from each facility's weekly hours (13 facilities with set hours, 17 open 24/7). It includes an "Open Now" filter and a weekly schedule on each facility.
- **One-tap community verification:** after calling or visiting, a patient can report "Phone worked", "Number wrong", "HMO accepted", "HMO rejected" or "Closed during listed hours". Only real reports are shown, with how long ago they were made. Server-side rules (see Deployment notes) limit each patient to one report of each kind per facility per day, and 20 reports an hour.

### Getting there

- **In-app directions** by road (OSRM), from the patient's location, a typed address or a dropped pin.
- **Google Maps handoff** for turn-by-turn navigation.

### Experience

- **Responsive layout:** a sidebar on desktop, and bottom sheets with a five-tab bottom navigation bar on phones.
- **System, Light and Dark themes.**
- **Loading and error screens:** a layout skeleton while the directory loads, and a recoverable error screen if it fails.
- **NDPA-aware Privacy and Terms pages,** written against the Nigeria Data Protection Act 2023.
- **Book a Visit prototype** at verified facilities, for demonstration only. Prices are samples, bookings stay on the patient's device, and no payment is taken.

## Planned for v1.1 and later

1. **"Covered for Me" compare sheet:** compare up to 3 facilities side by side on plan coverage, open status, distance and services.
2. **"Confirm Before You Go":** a pre-filled WhatsApp or SMS message to the facility's reception asking whether the patient's plan and service are available today. The database already has a `whatsapp_phone` column, but no facility has a number yet.
3. **Wider coverage:** grow from 30 to 50+ Abuja facilities, adding Gwarinpa, Lugbe, Kubwa and Karu.
4. **Real walk-in visit booking:** replace the on-device prototype with bookings that facilities receive and confirm.
5. **Provider Claim and Verification Portal (B2B):** facilities claim their listing, keep hours, services and accepted plans up to date, and go through MedNet verification.

## Deployment notes

- Run `supabase/migrations/20261206000000_facility_confirmations_guards.sql` once in each Supabase project. Without it, the server-side report limits do not apply.
- Credentials live in `.env.local` and are never committed.
