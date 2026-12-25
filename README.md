# QR Attendance

Attendance system with rotating QR codes. HTML, CSS, JavaScript, Supabase (Postgres, Auth, Realtime), deployed on Vercel.

## Features
- QR token changes every 30 s and expires in about 2 minutes (HMAC, checked in the database)
- Row Level Security: only registered faculty can read or change data
- One submission per student and per browser in each session
- Live attendance list, manual entry, CSV export

## Setup
1. Create a new Supabase project and run `supabase/schema.sql` in the SQL editor.
2. Add a teacher under Authentication > Users, then run the `insert into faculty` line at the end of the schema.
3. Put the project URL and anon key in `public/config.js`.
4. Push to GitHub and import the repo in Vercel (Framework preset: Other, no build command).

## Limitations
A student can still forward a fresh QR link to a friend, or use a second browser. There is no location or biometric check.
