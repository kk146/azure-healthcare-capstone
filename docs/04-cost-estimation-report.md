# Deliverable 4: Azure Pricing Calculator Cost Estimation Report

## 1. Estimation Assumptions
- **Primary Region:** East US (`eastus`) | **DR Region:** West US 2 (`westus2`)
- **Pricing Basis:** Microsoft Azure Pay-As-You-Go (PAYG) retail list estimates in **USD**, alongside **1-Year Reserved Instance (RI)** optimized projections.
- **Target Workload:** Mid-size hospital/clinic (~5,000 active patients, 150 clinicians, 24x7 availability, HIPAA/GDPR compliant).

---

## 2. Production Monthly Cost Breakdown

| Category | Azure Service | SKU / Configuration | Est. Monthly (PAYG) | Est. Monthly (1-Yr RI / Optimized) |
| :--- | :--- | :--- | ---: | ---: |
| **Compute** | Azure Kubernetes Service (AKS) | Control plane (Standard SLA) + 2× `Standard_D4s_v5` (4 vCPU, 16 GB) | \$353.00 | \$242.00 |
| **Containers** | Azure Container Registry (ACR) | Standard Tier (100 GB storage) | \$20.00 | \$20.00 |
| **Database (Primary)** | Azure SQL Database | General Purpose, Gen5, 2 vCores, 100 GB storage, TDE | \$384.00 | \$265.00 |
| **Database (DR)** | Azure SQL Active Geo-Replica | General Purpose, Gen5, 2 vCores (West US 2) + Geo-Backup | \$398.00 | \$275.00 |
| **Caching** | Azure Cache for Redis | Standard C1 (1 GB, HA replica, TLS 1.2) | \$101.00 | \$78.00 |
| **API Gateway** | Azure API Management (APIM) | Standard Tier (1 unit, SLA 99.95%) | \$680.00 | \$680.00 |
| **Networking & WAF** | Application Gateway v2 + WAF | WAF_v2, 2 capacity units, 200 GB data processed | \$315.00 | \$315.00 |
| **Edge / CDN** | Azure Front Door | Standard Tier + 500 GB egress | \$85.00 | \$85.00 |
| **Firewall** | Azure Firewall | Standard Tier (1 deployment + 500 GB processed) | \$920.00 | \$920.00 |
| **Secrets & Keys** | Azure Key Vault | Standard Tier (~50k ops/mo + 5 keys) | \$8.00 | \$8.00 |
| **Identity** | Microsoft Entra ID (Azure AD) | P1 (Conditional Access + MFA) — 150 staff licenses | \$900.00 | \$900.00 |
| **Observability** | Azure Monitor + Log Analytics + App Insights | 30 GB/month ingestion, 90-day retention | \$95.00 | \$80.00 |
| **Security Posture** | Microsoft Defender for Cloud | Defender for Containers + SQL + Key Vault | \$75.00 | \$75.00 |
| **Private Link** | Private Endpoints (SQL, Redis, KV) | 3 Private Endpoints + 500 GB data | \$27.00 | \$27.00 |
| **Subtotal (Core Production)** | | | **\$4,361.00 / mo** | **\$3,970.00 / mo** |
| **Optional Enterprise DDoS** | Azure DDoS Network Protection | Fixed monthly plan (protects up to 100 public IPs) | \$2,944.00 | \$2,944.00 |
| **Total (With DDoS Network Protection)** | | | **\$7,305.00 / mo** | **\$6,914.00 / mo** |

> **Cost Engineering Note:** For a single-application deployment, **Azure DDoS IP Protection** (\$199/mo per protected public IP) can replace the \$2,944/mo DDoS Network Protection Plan—saving **\$2,745/month (\$32,940/year)** while retaining full L3/L4 DDoS mitigation and telemetry.

---

## 3. Environment Comparison (Annualized Projection)

| Environment | Configuration Highlights | Monthly Estimate | Annual Estimate |
| :--- | :--- | ---: | ---: |
| **Development / Capstone Sandbox** | AKS Free tier (2× B2s), SQL Basic/S1, Redis Basic C0, APIM Consumption, No Firewall/DDoS Plan | **~\$185 / mo** | **~\$2,220 / yr** |
| **Production (Optimized + DDoS IP Protection)** | Full HA, Geo-Replicated SQL, AKS Standard, WAF v2, Firewall, Defender, 1-Yr RI | **~\$4,169 / mo** | **~\$50,028 / yr** |
| **Production (Enterprise DDoS Plan, PAYG)** | All services on Pay-As-You-Go + Full VNet DDoS Network Protection | **~\$7,305 / mo** | **~\$87,660 / yr** |

---

## 4. Cost Optimization Strategies
1. **Use Azure DDoS IP Protection instead of Network Protection Plan** when protecting fewer than 15 public IPs (immediate ~\$2,745/mo savings).
2. **1-Year / 3-Year Azure Reservations & Savings Plans:** Commit baseline AKS `D4s_v5` nodes and Azure SQL vCores to save **30%–55%**.
3. **AKS Autoscaling & Off-Peak Scale-Down:** Scale non-production AKS node pools to `0` overnight using AKS Start/Stop scheduling (65% dev/test savings).
4. **APIM Consumption / Developer Tier for Non-Prod:** Avoid paying \$680/mo for APIM Standard in Dev/QA environments.
5. **Log Analytics Retention Tiering:** Keep hot interactive logs for 90 days and archive HIPAA 7-year compliance logs to **Azure Storage Cool/Archive tier** (up to 90% storage cost reduction).
6. **Automated Financial Governance:** Enforce budget alerts (`budget-healthcloud-prod` in `infra/main.bicep`) at **80% actual** and **100% forecasted** spend, and remediate **Azure Advisor** cost alerts monthly.
