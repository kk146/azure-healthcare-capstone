# Azure Healthcare Management System — Capstone Project

A complete, production-inspired Healthcare Management System deployed on **Microsoft Azure**, including a runnable full-stack starter application, Azure Bicep Infrastructure-as-Code, Docker & AKS Kubernetes manifests, GitHub Actions CI/CD, all 5 Markdown deliverables, and a print/PDF-ready HTML capstone report.

## Repository Structure
- **`docs/`** — All 5 Capstone Deliverables + Print-Ready HTML Report:
  - [01-solution-architecture.md](docs/01-solution-architecture.md) (Phase 1 & Deliverable 1)
  - [02-azure-implementation-guide.md](docs/02-azure-implementation-guide.md) (Phases 2–8 & Deliverable 2)
  - [03-application-features-pseudocode.md](docs/03-application-features-pseudocode.md) (Deliverable 3)
  - [04-cost-estimation-report.md](docs/04-cost-estimation-report.md) (Deliverable 4)
  - [05-security-and-performance.md](docs/05-security-and-performance.md) (Deliverable 5)
  - [capstone-report.html](docs/capstone-report.html) (**Open in any browser → Print → Save as PDF**)
- **`app/`** — Working Full-Stack Starter Application:
  - `app/backend/` — Node.js REST API (zero external npm dependencies required locally) with OAuth2/JWT + MFA enforcement, RBAC, AES-256-GCM PHI encryption, Redis-compatible cache layer, digital prescription signing, and HIPAA audit logging.
  - `app/frontend/` — Interactive Healthcare Portal SPA (Patient, Doctor, and Admin views).
  - `app/docker-compose.yml` — Local multi-container setup (Redis + Backend + Nginx Frontend).
- **`infra/`** — Azure Infrastructure-as-Code:
  - [main.bicep](infra/main.bicep), [parameters.prod.json](infra/parameters.prod.json), [deploy.ps1](infra/deploy.ps1)
- **`k8s/`** — Azure Kubernetes Service (AKS) manifests (`namespace`, `backend-deployment` + HPA, `frontend-deployment` + HPA, `ingress` + WAF, `network-policy`).
- **`.github/workflows/ci-cd.yml`** — Automated GitHub Actions CI/CD pipeline (Test → ACR Build → AKS Rollout).

## Quick Start (Run Locally)
```powershell
cd app/backend
node src/server.js
```
Open `http://localhost:3000` in your browser and use the built-in **Demo Patient**, **Demo Doctor (MFA: `123456`)**, or **Demo Admin (MFA: `123456`)** buttons.

Run automated security & API verification tests:
```powershell
cd app/backend
node test/api.test.js
```
