# snowball

A 3D multiplayer seasonal party game (`/rooms/`), plus the original one-friend snowball page (`/`).
Static files, no build step: Three.js and supabase-js load from a CDN.

## Setup (Supabase)

1. Enable anonymous sign-ins (Authentication → Sign In / Providers).
2. In the SQL Editor run `migration.sql`, then `game.sql`. Both are safe to run again.
3. Put the project URL and publishable key in `rooms/config.js`.

Until `game.sql` has been run, invite links fall back to the older 2D room (`rooms/classic.html`).

## How it works

- `game.sql` decides throws (range, cover, ammo, cooldowns), hits, points, purchases and round results.
  Clients only ask. Movement is sent over Realtime Broadcast; the database keeps a coarse, speed-limited copy for checking hits.
- Modes: Free Play, Last Player Standing (out at 30 hits; a 60-second countdown once a knockout leaves 3 or fewer), Team Battle, Score Challenge (3 minutes).
- Points: hit 10, long shot +5, first splat +5, three in a row +15, round win +50.

## Controls

Move with WASD / arrows or the joystick. Click, tap or drag to aim and release to throw.
Space jumps, R scoops a new projectile, 1-8 pick a projectile or ability.

## Limits

- Accounts are anonymous, so points belong to one browser.
- The server limits speed and checks distances, but it does not simulate movement, so a modified client can still dodge.
- Supabase free plans cap Realtime messages per second; large busy rooms may lag there.
