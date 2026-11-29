# Git Internals Dashboard

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](../../LICENSE)
[![GitHub last commit](https://img.shields.io/github/last-commit/wso2-open-operations/cs-tools/main?path=apps%2Fgit-internals-dashboard)](https://github.com/wso2-open-operations/cs-tools/commits/main/?path=apps/git-internals-dashboard)
[![GitHub issues](https://img.shields.io/github/issues/wso2-open-operations/cs-tools.svg)](https://github.com/wso2-open-operations/cs-tools/issues)

Git Internals Dashboard is an SLA dashboard for product team leads, built as a React single-page application. It covers the internal GitHub issues that CS raises as product discussions, and shows both the Acknowledgement SLA and the Resolution SLA for them.

## Why Git Internals Dashboard?

Product team leads need to see how quickly the issues CS raises with them are acknowledged and resolved, and whether those issues are on track against their SLA. Piecing this together by hand from GitHub's own UI does not scale once several repositories and projects are involved.

Git Internals Dashboard addresses this by reading SLA results that are already computed elsewhere:

- The CSM entity-service owns SLA calculation for product discussions and computes the dashboard's figures,
- The CSM Product Dashboard API exposes those figures through the Choreo gateway,
- A React SPA visualizes issue volume, SLA breach risk, and compliance trends over time.

## Features

- **Acknowledgement and Resolution SLA**
  The dashboard shows both SLAs for product discussions. Priority tiers come from the server; the app does not define them.
- **Metrics & Trends**
  An overview, a time series, and an item list are read from the CSM Product Dashboard API for the dashboard's charts and tables.
- **Privacy-Conscious by Design**
  The API returns no case, customer, account, or opener data. See [Privacy](#privacy) below.
- **Identity Integration**
  The webapp authenticates via an OIDC-compatible identity provider (Asgardeo).

## Project Structure

```bash
.
├── webapp                   # React + TypeScript SPA
│   └── README.md             # Detailed webapp documentation
└── README.md                 # You're here
```

## Architecture

```
Browser (webapp SPA, signed in with Asgardeo)
  │  Authorization: Bearer <access token>
  ▼
Choreo gateway
  ▼
CSM Product Dashboard API (integrations/csm-integration-service)
  ▼
CSM entity-service (SLA calculation)
```

- The app is a single-page application only. It has no backend, database, sync, or SLA engine of its own.
- The CSM Product Dashboard API has three read-only routes: `GET /product-dashboard/overview`, `GET /product-dashboard/timeseries`, and `GET /product-dashboard/items`.
- Data freshness is determined by CSM: issue data is updated by CSM's webhook and an hourly reconcile.

## Technologies Used

### Frontend

- **Framework**: React 19 + TypeScript (Vite)
- **UI**: WSO2 Oxygen UI
- **Data Layer**: TanStack Query
- **Authentication**: Asgardeo (`@asgardeo/react`)

## Getting Started

### Prerequisites

- Node.js 24 (LTS)
- `pnpm` 10

### Frontend Setup Guide

- [Webapp](./webapp/README.md)

The `GID_BACKEND_BASE_URL` setting in `webapp/public/config.js` is the gateway URL of the CSM Product Dashboard API.

## Privacy

The three routes return aggregate figures and per-item SLA data for product discussions. They return no case, customer, account, or opener data, and the webapp stores nothing beyond what it receives from them.

## Reporting Issues

### 1. Opening an issue

Please use this repository's issue tracker and include reproduction steps, expected behavior, actual behavior, and relevant logs.

### 2. Reporting security issues

Please do not report security issues through public issues. Follow the [WSO2 Security Vulnerability Reporting Guidelines](https://security.docs.wso2.com/en/latest/security-reporting/vulnerability-reporting-guidelines/).

## Contributing

Contributions are welcome. Create a feature branch, keep changes focused, and submit a pull request with a clear description and verification steps.

## License

Git Internals Dashboard is licensed under Apache 2.0. See the [LICENSE](../../LICENSE) file for details.
