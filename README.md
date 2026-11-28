# Bizly

**Bizly** is a full-stack business management SaaS platform built for service-based businesses. It centralizes client management, appointment scheduling, and revenue tracking in a single, clean interface — giving business owners a real-time view of their operations.

---

## Screenshots

![Dashboard Overview](bizly-frontend/public/overview.png)

![Client Management](bizly-frontend/public/client.png)

![Appointment Schedule](bizly-frontend/public/schedule.png)

---

## Features

- **Authentication** — JWT-based register/login with "Remember Me" support and automatic token expiry handling
- **Multi-tenancy** — every resource (clients, appointments, services) is scoped to the authenticated user's company
- **Dashboard** — real-time stats: total clients, appointments and revenue pulled directly from the database
- **Client Management** — full CRUD: add, edit, search and delete clients, with unique email constraint per company
- **Appointment Scheduling** — create, edit and delete appointments with automatic client resolution and service linking
- **Protected Routes** — all API endpoints require a valid Bearer token, with guard checks at every layer

---

## Tech Stack

### Frontend

| Technology | Version | Purpose |
|---|---|---|
| [Next.js](https://nextjs.org/) | 16.3.5 | React framework with App Router and file-based routing |
| [React](https://react.dev/) | 19 | UI component model and state management |
| [TypeScript](https://www.typescriptlang.org/) | 5 | Static typing across all components and API calls |
| [Tailwind CSS](https://tailwindcss.com/) | 4 | Utility-first styling with CSS custom properties for theming |
| [Base UI](https://base-ui.com/) | 1.8 | Accessible headless components (dropdown menus, etc.) |
| [Lucide React](https://lucide.dev/) | 1.47 | Icon library |
| [Sonner](https://sonner.emilkowal.ski/) | 2 | Toast notifications |
| [js-cookie](https://github.com/js-cookie/js-cookie) | 3 | Client-side cookie management for auth token storage |
| [Geist](https://vercel.com/font) | — | Vercel's font for clean UI typography |

### Backend

The backend is being rewritten from Python/FastAPI to Go. The last version with the Python backend is tagged [`python-backend-final`](https://github.com/natajuniorpinheirodasilva-ui/Bizly/tree/python-backend-final).

| Technology | Version | Purpose |
|---|---|---|
| [Go](https://go.dev/) | 1.27 | Language; HTTP routing with the standard library `net/http` |
| [PostgreSQL](https://www.postgresql.org/) | 17 | Database, with Row Level Security isolating each company's data |
| [pgx](https://github.com/jackc/pgx) | 5 | PostgreSQL driver and connection pool |
| [goose](https://github.com/pressly/goose) | 3 | SQL migrations, embedded in the binary |
| [embedded-postgres](https://github.com/fergusstrange/embedded-postgres) | 1.34 | Runs Postgres alongside the API in development, no install needed |
| [golang-jwt](https://github.com/golang-jwt/jwt) | 5 | JWT generation and verification for auth |
| [x/crypto/bcrypt](https://pkg.go.dev/golang.org/x/crypto/bcrypt) | — | Secure password hashing |

---

## Data Models

```
Company ──< User
        ──< Customer
        ──< Service
        ──< Appointment >── Customer
                        >── Service
                        >── User
        ──< Availability
```

Each company is fully isolated. Users, clients, services and appointments all belong to a single company, ensuring data separation between tenants.

---

## Project Structure

```
Bizly/
├── bizly-frontend/          # Next.js application
│   ├── src/app/
│   │   ├── (auth)/          # Login & Register pages
│   │   ├── dashboard/       # Protected dashboard pages
│   │   │   ├── page.tsx     # Overview with live stats
│   │   │   ├── clients/     # Client management
│   │   │   └── schedule/    # Appointment scheduling
│   │   └── page.tsx         # Landing page
│   ├── src/components/      # Shared UI components
│   └── src/lib/api.ts       # Centralized fetch wrapper with auto auth header
│
└── bizly-api/               # Go API
    ├── cmd/api/             # Entrypoint
    ├── internal/
    │   ├── auth/            # Password hashing and JWT
    │   ├── config/          # Environment configuration
    │   ├── database/        # Embedded Postgres, migrations, tenant transactions
    │   └── httpapi/         # Routes, middleware (CORS, auth, logging), handlers
    └── db/migrations/       # SQL schema and RLS policies
```

---

## Getting Started

### Backend

```bash
cd bizly-api

# First time: create .env and fill in the passwords and JWT_SECRET
cp .env.example .env

# Start the API (an embedded Postgres starts with it)
go run ./cmd/api
```

See [bizly-api/README.md](bizly-api/README.md) for details.

### Frontend

```bash
cd bizly-frontend

# Install dependencies
npm install

# Create .env.local
echo "NEXT_PUBLIC_API_URL=http://127.0.0.1:8080" > .env.local

# Start the dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## API Overview

All endpoints are prefixed with `/api/v1`. Protected routes require `Authorization: Bearer <token>`.

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/auth/register` | Create a new company + admin user |
| `POST` | `/auth/login` | Authenticate and receive JWT |
| `GET` | `/dashboard/stats` | Live totals: clients, appointments, revenue |
| `GET` | `/clients` | List all clients for the company |
| `POST` | `/clients` | Add a new client |
| `PUT` | `/clients/:id` | Update client details |
| `DELETE` | `/clients/:id` | Remove a client |
| `GET` | `/appointments` | List all appointments |
| `POST` | `/appointments` | Create an appointment |
| `PUT` | `/appointments/:id` | Edit an appointment |
| `DELETE` | `/appointments/:id` | Delete an appointment |