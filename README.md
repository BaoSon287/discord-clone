# Discord Clone

A research project for a Discord-style communication platform.

## Current status

- React authentication screens and protected routing are present.
- Express authentication endpoints (`register`, `login`, and `me`) are present.
- PostgreSQL and Prisma are configured with an initial `User` migration.
- Server, channel, realtime messaging, voice/video, and synchronized YouTube features are not implemented yet.

## Stack

- Frontend: React, Vite, TypeScript, Tailwind CSS
- Backend: Node.js, Express, TypeScript
- Database: PostgreSQL, Prisma ORM
- Authentication: JWT, bcrypt
- Planned: Socket.IO, LiveKit, Redis

## Prerequisites

- Node.js `20.19.x`, `22.12.x`, or `24+`
- npm
- Docker with Docker Compose, or another PostgreSQL instance

## Local setup

1. Start PostgreSQL:

   ```bash
   docker compose up -d postgres
   ```

2. Configure the API. Keep real credentials and secrets only in `server/.env`:

   ```bash
   cp server/.env.example server/.env
   ```

   Replace `JWT_SECRET` with a long, random value. Update `DATABASE_URL` if you are not using the included Docker Compose service.

3. Install dependencies, generate the Prisma client, and apply existing migrations:

   ```bash
   npm --prefix server ci
   npm --prefix server run prisma:generate
   cd server && npx prisma migrate deploy && cd ..
   npm --prefix client ci
   ```

   `prisma migrate deploy` applies committed migrations without resetting or deleting existing data.

4. Optionally configure the frontend API URL:

   ```bash
   cp client/.env.example client/.env
   ```

5. Run the API and frontend in separate terminals:

   ```bash
   npm --prefix server run dev
   npm --prefix client run dev
   ```

The frontend runs at `http://localhost:5173` and the API at `http://localhost:3000` by default. The API health endpoint is `GET /api/health`.

## Verification

```bash
npm --prefix server run prisma:validate
npm --prefix server run typecheck
npm --prefix server run build
npm --prefix client run typecheck
npm --prefix client run lint
npm --prefix client run build
```

## Repository structure

- `client/`: React frontend
- `server/`: Express API and Prisma schema/migrations
- `docs/`: architecture, database, and report documentation
