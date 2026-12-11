# Wedora hosting setup

Yes. The customer website (`Wedora/`, port 3000) and staff dashboard (`dashboard/`, port 3001) can both be hosted. They are separate Next.js apps, so create a hosting service for each app and connect both to the same backend API. The backend API is also required for login, saved invitations, and dashboard data. Existing localhost values and local run commands remain the defaults.

Before deployment, choose the public HTTPS URLs for the website, dashboard, and API. Set up MySQL 8 or MariaDB 10.4+ reachable by the API host and plan database backups. Configure Cloudinary for customer photo uploads and SMTP for email delivery when needed. Provider credentials can be added later in environment settings; never commit them.

## Website (`Wedora/`)

Use [`../.env.production.example`](../.env.production.example) as the environment key list. Set the public API URL before building, because `NEXT_PUBLIC_*` values are embedded in browser bundles.

```env
NODE_ENV=production
NEXT_PUBLIC_API_URL=https://api.example.com/api/v1
```

Create a Node.js hosting service with the project root set to `Wedora/`. Run `npm ci`, `npm run build`, then `npm run start`. If the provider asks for a port, use `3000` or its assigned `PORT` if the app's start command is configured to accept it.

## Staff dashboard (`dashboard/`)

Set `NEXT_PUBLIC_API_URL` to the public API and `NEXT_PUBLIC_WEBSITE_URL` to the customer website origin.

```env
NODE_ENV=production
NEXT_PUBLIC_API_URL=https://api.example.com/api/v1
NEXT_PUBLIC_WEBSITE_URL=https://www.example.com
```

Create a second Node.js hosting service with its project root set to `dashboard/`. Run `npm ci`, `npm run build`, then `npm run start`. If the provider asks for a port, use `3001` or its assigned `PORT` if the app's start command is configured to accept it.

## API (`backend/`)

Use [`../../backend/.env.example`](../../backend/.env.example) as the environment key list. Replace all placeholders with provider values.

```env
NODE_ENV=production
PORT=5000
TRUST_PROXY=1
CORS_ORIGINS=https://www.example.com,https://dashboard.example.com
WEBSITE_URL=https://www.example.com
DB_HOST=your-mysql-host
DB_PORT=3306
DB_USER=your-database-user
DB_PASSWORD=your-strong-database-password
DB_NAME=wedora
JWT_ACCESS_SECRET=replace-with-a-random-secret-at-least-32-characters
```

Generate the JWT secret with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. Add Cloudinary and SMTP variables from the API environment example when needed. `TRUST_PROXY=1` suits one trusted reverse proxy; adjust for the hosting topology. Restrict database network access to the API host where possible.

Run `npm ci`, `npm run build`, `npm run db:schema` once, then `npm start`. Set the admin password with `npm run seed:admin -- --email you@example.com --password "a-unique-strong-password" --name "Admin"`; don't use the default example credentials in production.

## Domains and local development

For example, point `www.example.com` to the customer website service, `dashboard.example.com` to the dashboard service, and `api.example.com` to the backend service. Enable HTTPS for all three. Set the same public API URL in both frontend services. The API must be reachable at `/api/v1` from both frontend origins. Set `CORS_ORIGINS` to the exact website and dashboard origins without trailing slashes. `WEBSITE_URL` must be the customer website origin so invitation and email links point to the live site.

For local work, continue using the existing localhost `.env` and `.env.local` settings and instructions in the root, backend, and dashboard READMEs. Keep production secrets in hosting settings or untracked environment files.
