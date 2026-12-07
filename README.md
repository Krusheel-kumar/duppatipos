# Duppati Textile POS

Production MVP for **Duppati Textile Retail Billing**, built with **React (Vite)** frontends and a lightweight **Node.js + Fastify + Drizzle ORM + PostgreSQL (Neon-ready)** backend.

## Repository Structure

```text
├── apps/
│   ├── pos-cashier/       # React + Vite POS Cashier billing & barcode app
│   └── admin-portal/      # React + Vite Store Admin portal
├── services/
│   └── pos-api/           # Node.js + Fastify + Drizzle REST API (Railway-ready)
├── infra/
│   └── docker-compose.yml # Local PostgreSQL 16 container for development
└── package.json           # Workspace scripts
```

## Quick Start (Local Development)

1. **Start Local PostgreSQL**
   ```bash
   docker compose -f infra/docker-compose.yml up -d
   ```

2. **Setup & Seed Backend (`services/pos-api`)**
   ```bash
   cd services/pos-api
   cp .env.example .env
   npm install
   npm run db:push
   npm run db:seed
   npm run dev
   ```
   Backend runs on `http://localhost:8080` (`GET /api/v1/health`).

3. **Run POS Cashier Frontend (`apps/pos-cashier`)**
   ```bash
   cd apps/pos-cashier
   cp .env.example .env.local
   npm install
   npm run dev
   ```
   Frontend runs on `http://localhost:5173`. Sign in via sidebar **Sign In (API)** with:
   - Cashier: `cashier@krunnex.com` / `cashier123`
   - Admin: `admin@krunnex.com` / `admin123`

4. **Run Admin Portal (`apps/admin-portal`)**
   ```bash
   npm run dev:admin
   ```
