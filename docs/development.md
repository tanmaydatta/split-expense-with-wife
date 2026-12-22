# Development Setup

## Prerequisites

- **Node.js** (v18 or higher)
- **Yarn** (package manager)
- **Git** (version control)
- **Cloudflare Account** (for Workers and D1 database)

## Form Development Patterns

The project uses **TanStack Form** with **Zod validation** for form management. This provides type-safe forms with runtime validation.

### Form Implementation Pattern

```tsx
import { useForm } from "@tanstack/react-form";
import { LoginFormSchema, LoginFormInput } from "split-expense-shared-types";

const form = useForm({
  defaultValues: {
    identifier: "",
    password: "",
  } as LoginFormInput,
  validators: {
    onChange: LoginFormSchema, // Zod schema for validation
  },
  onSubmit: async ({ value }) => {
    // Handle form submission
  },
});

// In JSX:
<form.Field name="identifier">
  {(field) => (
    <Input
      value={field.state.value}
      onChange={(e) => field.handleChange(e.target.value)}
      data-test-id="identifier-input" // Always preserve test IDs
    />
  )}
</form.Field>
```

### Validation Schemas

All form validation schemas are defined in `shared-types/index.ts` using Zod:

- `LoginFormSchema` - Login form validation
- `SignUpFormSchema` - Registration form validation  
- `DashboardFormSchema` - Dashboard form validation
- `CreateScheduledActionSchema` - Scheduled actions validation

### Key Benefits

- **Type Safety**: TypeScript types auto-generated from Zod schemas
- **Runtime Validation**: Client-side validation with clear error messages
- **Consistency**: Shared schemas between frontend and backend
- **Maintainability**: Centralized validation logic

## Initial Setup

### 1. Clone Repository

```bash
git clone https://github.com/tanmaydatta/split-expense-with-wife.git
cd split-expense-with-wife
```

### 2. Install Dependencies

```bash
# Install main app dependencies
yarn install

# Install CF Worker dependencies
cd cf-worker
yarn install
cd ..
```

### 3. Environment Configuration

The project uses different environments for development and production, configured through `cf-worker/wrangler.toml`.

## Development Commands

### Frontend (React App)

```bash
# Start local development server with Netlify (for testing only)
netlify dev

# Alternative React development server (port 3000)
yarn start

# Build for production
yarn build

# Run unit tests with CRACO
yarn test

# Run E2E tests with Playwright
yarn test:e2e

# Run E2E tests with browser UI
yarn test:e2e:headed

# Debug E2E tests
yarn test:e2e:debug

# Run both unit and E2E tests
yarn test:all

# TypeScript check and ESLint (fails on warnings)
yarn lint
```

### Cloudflare Worker Backend

#### Plaid Sandbox setup

Bank imports use Plaid Sandbox only. Set `PLAID_CLIENT_ID`, `PLAID_SANDBOX_SECRET`, and `PLAID_TOKEN_ENCRYPTION_KEY` (a random string of at least 32 characters) as secrets in `cf-worker/.dev.vars` for local work, or with `wrangler secret put <NAME> -e dev` for the development Worker. Never commit or print their values. `PLAID_SANDBOX_ENABLED=true` is configured for local and development environments in `wrangler.toml`; the production environment does not enable it. Apply D1 migrations `0025`–`0027` locally or on development before connecting a bank. The token encryption key must remain stable or saved Item tokens cannot be decrypted.

The connection and sync layers support Link exchange, selected accounts, cursor-based Transactions sync, verified Plaid webhooks on the development Worker, update-mode reconnect, and disconnect. New accounts start unselected; selecting one backfills its history, and deselecting deletes its private imported rows. Disconnecting revokes the Plaid Item and deletes its private source data while leaving confirmed shared expenses intact. A signed permission-revoked webhook also deletes that Item’s private source data. A local Worker cannot receive Plaid webhooks directly; use **Sync now** in the UI. The webhook URL is derived from the Worker `BASE_URL` and is sent only for HTTPS environments. Plaid Sandbox test credentials are required for live Link testing; local type checks run without them. Review actions are explicit: Match links an existing expense, Add creates a shared expense, and Ignore hides a bank row from the review inbox. Imports never mark bills paid or update budgets automatically.

Navigate to `cf-worker/` directory:

```bash
cd cf-worker

# Start local worker development
yarn dev

# Run unit tests with Vitest
yarn test

# Run tests with coverage report
yarn test:coverage

# Deploy to development environment (builds for budget-dev, runs tests, preserves Worker secrets, seeds dummy users)
yarn deploy:dev

# Deploy to production environment (includes build, tests)
yarn deploy:prod

# For a direct development Wrangler deploy, first build the UI with
# REACT_APP_AUTH_BASE_URL=https://budget-dev.wastd.dev and
# REACT_APP_API_BASE_URL=/.netlify/functions, then clean build/_redirects.
# Use wrangler deploy -e dev --keep-vars to retain existing dev secrets.

# TypeScript check and Biome linting
yarn lint

# Auto-fix linting issues with Biome
yarn lint:fix
```

### Database (Cloudflare D1)

Navigate to `cf-worker/` directory:

```bash
cd cf-worker

# Open Drizzle Studio for remote DB
yarn db:studio

# Open Drizzle Studio for local DB
yarn db:studio:local

# Generate migration files
yarn db:generate

# Apply migrations to local D1 database
yarn db:migrate:local

# Apply migrations to dev D1 database
yarn db:migrate:dev

# Apply migrations to production D1 database
yarn db:migrate:prod
```

## Local Development Workflow

### 1. Start Development Environment

```bash
# Terminal 1: Start the CF Worker (backend)
cd cf-worker
yarn dev

# Terminal 2: Start React development server (frontend)
yarn start
```

The development setup provides:
- **Frontend**: http://localhost:3000 (React dev server)
- **Backend**: http://localhost:8787 (Cloudflare Worker)
- **Database**: Local D1 SQLite database

### 2. Database Development

#### Creating Migrations

```bash
cd cf-worker

# 1. Modify schema in src/db/schema/schema.ts
# 2. Generate migration with custom name
yarn db:generate --name your-migration-name

# 3. Apply migration to local database
yarn db:migrate:local
```

#### Database Tools

```bash
# View database in browser interface
yarn db:studio:local

# Inspect current schema
yarn db:introspect
```

### 3. Testing During Development

```bash
# Run backend tests
cd cf-worker
yarn test

# Run frontend tests  
yarn test

# Run E2E tests
yarn test:e2e
```

## Running e2e tests

E2E tests run against a **local** cf-worker by default, booted automatically by Playwright's `webServer` config alongside the React dev server. There is no need to point at the deployed dev worker.

Common commands:

- `yarn test:e2e` — runs the main app specs across Chromium, Mobile Chrome, and Mobile Safari against the local backend.
- `yarn test:e2e:fresh` — wipes local D1, applies migrations, then runs the same suite. Use this for a clean deterministic run.
- `yarn test:e2e:remote` — runs against the deployed dev worker (`E2E_BACKEND_URL=https://budget-dev.wastd.dev`). Tests that require fixtures are skipped automatically since the seed endpoint is local-only.
- `yarn playwright test --config playwright.bulk-categories.config.ts` — runs the static-preview specs (`bulk-categories`, `budget-category-badges`, `category-insights`, `budget-transfers`, `budget-rename`) against `http://127.0.0.1:4326`. These are excluded from the main app config.

The main config runs tests in parallel (`fullyParallel: true`, `E2E_WORKERS` defaults to `4`). Override with `E2E_WORKERS=2` if needed. Traces are collected on first retry; use `PW_TRACE=on` or `PW_VIDEO=1` only when debugging. Use `PLAYWRIGHT_SLOWMO=400` for headed debugging.

To run e2e locally you need `cf-worker/.dev.vars` with at least:

```
E2E_SEED_SECRET=local-only-do-not-deploy
```

The Playwright config reads `E2E_SEED_SECRET` from `cf-worker/.dev.vars` automatically when it is not exported in your shell. (`AUTH_TRUSTED_ORIGINS` is configured via `cf-worker/wrangler.toml` and already includes `http://localhost:3000` in local mode, so no extra config is needed.)

## Project Structure

```
split-expense-with-wife/
├── src/                    # React frontend source
│   ├── components/         # Reusable UI components
│   ├── pages/             # Route-level pages
│   ├── redux/             # State management
│   └── services/          # API service layer
├── cf-worker/             # Cloudflare Worker backend
│   ├── src/               # Worker source code
│   │   ├── handlers/      # API endpoint handlers
│   │   ├── db/           # Database schema and migrations
│   │   ├── workflows/     # Cloudflare Workflows
│   │   └── tests/        # Backend tests
│   └── wrangler.toml     # Cloudflare configuration
├── shared-types/          # Shared TypeScript types
├── docs/                  # Documentation
├── build/                 # Production build output
└── deploy.sh             # Deployment script
```

## Environment Configuration

### Local Development

- **Database**: Local D1 SQLite
- **Frontend**: http://localhost:3000
- **Backend**: http://localhost:8787
- **Authentication**: Local session management

### Development Environment

- **Frontend**: Deployed to Cloudflare Workers
- **Backend**: `budget-dev.wastd.dev` (custom domain; `splitexpense-dev.tanmaydatta.workers.dev` also resolves to the same worker)
- **Database**: Cloudflare D1 (splitexpense-dev)

### Production Environment

- **Frontend**: Deployed to Cloudflare Workers  
- **Backend**: `splitexpense.tanmaydatta.workers.dev`
- **Database**: Cloudflare D1 (splitexpense)

## Code Quality Tools

### Linting and Formatting

- **Frontend**: ESLint + Prettier
- **Backend**: Biome (linting + formatting)
- **TypeScript**: Strict type checking

### Git Hooks

Pre-commit hooks automatically run:
- Biome formatting for changed files
- Linting checks for React app and CF Worker
- Tests for CF Worker

### Testing Strategy

- **Frontend**: Jest + React Testing Library (unit tests)
- **E2E**: Playwright (full user workflows)
- **Backend**: Vitest with Cloudflare Workers testing pool
- **Coverage**: Istanbul coverage reports

## Common Development Tasks

### Adding a New API Endpoint

1. Create handler in `cf-worker/src/handlers/`
2. Add route in `cf-worker/src/index.ts`
3. Define types in `shared-types/index.ts`
4. Add tests in `cf-worker/src/tests/`
5. Update frontend service layer

### Database Schema Changes

1. Modify `cf-worker/src/db/schema/schema.ts`
2. Generate migration: `yarn db:generate --name migration-name`
3. Apply locally: `yarn db:migrate:local`
4. Test changes
5. Commit migration files

### Adding Scheduled Actions

1. Define action data type in `shared-types/index.ts`
2. Add validation schema
3. Implement execution logic in workflows
4. Add tests for new action type
5. Update frontend UI if needed

## Troubleshooting

### Common Issues

**Database Connection Issues:**
```bash
# Reset local database
cd cf-worker
rm -rf .wrangler/state
yarn db:migrate:local
```

**Type Errors:**
```bash
# Rebuild shared types
cd shared-types
yarn build
```

**Worker Not Starting:**
```bash
# Clear wrangler cache
cd cf-worker
npx wrangler dev --persist-to=.wrangler/state
```

### Scheduled history test timeouts

The `createSingleHistoryEntry > should create new history entry successfully` test has intermittently timed out in Cloudflare Builds while passing locally. The cause is still unconfirmed. On failure, it emits `Scheduled history test diagnostic:` with phase checkpoints around the scheduled action insert, workflow import, history creation, and history query. Each checkpoint includes elapsed `Date.now()` and `performance.now()` values; the record also includes the process shim's Node compatibility version. That compatibility value is not the CI host's Node version; obtain the host version from the build setup logs. It contains no fixture IDs, user data, or credentials.

Use the last checkpoint before `failure reported` to identify the operation still pending, and compare the elapsed clocks with the build log timestamps. Preserve this diagnostic and the original timeout output when investigating. A passing run emits no diagnostic; the existing timeout and assertions remain in effect.

Run the affected file from `cf-worker/` with `yarn vitest run src/tests/scheduled-actions.test.ts`, then use `yarn test` for the full Worker suite. This instrumentation gathers evidence for a future fix; it does not establish or fix the timeout's root cause.

### Debug Mode

```bash
# Enable debug logging
cd cf-worker
yarn dev --local --persist-to=.wrangler/state

# Run tests in watch mode
yarn test:watch
```

## IDE Configuration

### VS Code Extensions

Recommended extensions:
- ESLint
- Prettier
- TypeScript Importer
- Drizzle ORM
- Cloudflare Workers

### TypeScript Configuration

The project uses strict TypeScript settings:
- `strict: true`
- `noUncheckedIndexedAccess: true`
- Path mapping for imports
