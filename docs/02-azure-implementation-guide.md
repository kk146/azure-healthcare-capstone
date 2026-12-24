# Deliverable 2: End-to-End Azure Implementation Guide (Phases 2–8)

This guide outlines the exact implementation steps (Azure CLI + Infrastructure-as-Code) to deploy the Healthcare Management System securely on Microsoft Azure. Automated Bicep templates are provided in [infra/main.bicep](../infra/main.bicep).

---

## Phase 2: Azure Networking Implementation
**Objective:** Establish a segmented Virtual Network with perimeter WAF, DDoS protection, NSGs, and Azure Firewall.

### Subnet Design (`vnet-healthcloud-prod` — `10.10.0.0/16`)
| Subnet Name | CIDR Block | Purpose |
| :--- | :--- | :--- |
| `snet-appgw` | `10.10.1.0/24` | Application Gateway v2 + WAF |
| `AzureFirewallSubnet` | `10.10.2.0/26` | Azure Firewall (mandatory subnet name) |
| `snet-aks` | `10.10.3.0/24` | AKS Worker Nodes (Azure CNI) |
| `snet-apim` | `10.10.4.0/24` | Azure API Management (Internal VNet mode) |
| `snet-data` | `10.10.5.0/24` | Private Endpoints for SQL, Redis, and Key Vault |

### Key Implementation Steps
```powershell
# 1. Create Resource Group
az group create --name rg-healthcloud-prod --location eastus --tags Compliance=HIPAA-GDPR

# 2. Create VNet and initial subnet
az network vnet create -g rg-healthcloud-prod -n vnet-healthcloud-prod `
  --address-prefix 10.10.0.0/16 --subnet-name snet-aks --subnet-prefix 10.10.3.0/24

# 3. Create NSG for Data Subnet (Allow only SQL 1433 & Redis 6380 from AKS)
az network nsg create -g rg-healthcloud-prod -n nsg-data-healthcloud-prod
az network nsg rule create -g rg-healthcloud-prod --nsg-name nsg-data-healthcloud-prod `
  -n Allow-AKS-To-Data --priority 100 --direction Inbound --access Allow --protocol Tcp `
  --source-address-prefixes 10.10.3.0/24 --destination-port-ranges 1433 6380

# 4. Create WAF Policy (OWASP 3.2 in Prevention mode)
az network application-gateway waf-policy create -g rg-healthcloud-prod -n waf-healthcloud-prod
```
- Attach **Azure DDoS Protection Plan** to `vnet-healthcloud-prod` for production volumetric attack mitigation.
- Route outbound AKS egress traffic through **Azure Firewall** (`10.10.2.0/26`) using a User-Defined Route (UDR `0.0.0.0/0 -> Firewall Private IP`).

---

## Phase 3: Identity & Access Management (IAM) Setup
**Objective:** Configure Microsoft Entra ID (Azure AD) with RBAC, Conditional Access MFA, and OAuth 2.0 / OIDC.

### Role-Based Access Control (RBAC) Matrix
| Role | Appointments | EHR Records | Digital Prescriptions | Audit Logs | MFA Required |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Patient** | Book / View Own | Read Own Only | Read Own Only | No | Optional |
| **Doctor** | View / Complete Assigned | Create / Read Assigned | Issue / Sign | No | **Mandatory** |
| **Administrator** | View / Manage All | Metadata Only (No PHI write) | View All | Full Access | **Mandatory** |

### Implementation Steps
1. **App Registration:** Register `HealthCloud-API` and `HealthCloud-SPA` in Microsoft Entra ID; expose API scopes (`Appointments.Write`, `EHR.Read`, `EHR.Write`, `Prescriptions.Issue`).
2. **App Roles:** Define `Patient`, `Doctor`, and `Admin` app roles in the manifest so JWT access tokens include the `roles` claim.
3. **Conditional Access Policy:** Create a policy targeting the `Doctors` and `Administrators` Entra security groups requiring **Multi-Factor Authentication (MFA)** on every sign-in (`amr` claim includes `mfa`).
4. **AKS Entra Integration:** Enable `--enable-aad --enable-azure-rbac` on the AKS cluster so `kubectl` access is governed by Azure RBAC.

---

## Phase 4: Security & Compliance Implementation
**Objective:** Protect PHI with Key Vault, secure APIs with APIM + WAF, and enable Microsoft Defender for Cloud.

1. **Azure Key Vault:** Deploy with **RBAC authorization**, **Soft Delete (90 days)**, **Purge Protection**, and **Private Endpoint** (`publicNetworkAccess: Disabled`). Store the AES-256 PHI master key and SQL connection strings.
2. **Azure API Management (APIM):** Place APIM in front of the AKS backend with inbound policies:
   - `<validate-jwt>` verifying Entra ID issuer, audience, and role claims.
   - `<rate-limit-by-key>` (e.g., 100 requests/minute per user) to prevent abuse.
3. **Microsoft Defender for Cloud:** Enable Defender plans for **Containers (AKS)**, **Azure SQL**, **Key Vault**, and **App Service/APIs**.
4. **HIPAA & GDPR Compliance:** Assign the built-in Azure Policy initiatives **HIPAA HITRUST 9.2** and **ISO 27001 / GDPR** at the subscription or resource group scope.

---

## Phase 5: Containerization & Automated Deployment
**Objective:** Package frontend and backend as hardened Docker containers, push to ACR, and deploy to AKS via CI/CD.

```powershell
# 1. Provision ACR & AKS (automated via infra/main.bicep)
az deployment group create -g rg-healthcloud-prod --template-file infra/main.bicep `
  --parameters infra/parameters.prod.json

# 2. Build & push hardened images directly in ACR
az acr build --registry acrhealthcloudprod --image healthcare-backend:v1 app/backend
az acr build --registry acrhealthcloudprod --image healthcare-frontend:v1 app/frontend

# 3. Deploy to AKS with HPA & Zero-Trust NetworkPolicy
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/network-policy.yaml
kubectl apply -f k8s/backend-deployment.yaml
kubectl apply -f k8s/frontend-deployment.yaml
kubectl apply -f k8s/ingress.yaml
```
- Automated CI/CD is configured in [.github/workflows/ci-cd.yml](../.github/workflows/ci-cd.yml) using passwordless **GitHub OIDC Federated Credentials** to Azure.

---

## Phase 6: Performance Optimization & Monitoring
**Objective:** Monitor real-time health, accelerate reads with Redis, and auto-scale compute.

1. **Azure Monitor & Log Analytics:** Collect AKS Container Insights (`omsagent`), Azure SQL Diagnostic Logs, Firewall logs, and WAF logs in a central workspace (`law-healthcloud-prod`, 90-day retention).
2. **Application Insights:** Track API latency (P95/P99), failed requests, dependency duration (SQL & Redis), and end-to-end distributed traces.
3. **Azure Cache for Redis:** Cache doctor directories (`TTL: 120s`) and appointment lists (`TTL: 30s`) using the **Cache-Aside pattern**, invalidating keys on writes.
4. **AKS Auto-Scaling:**
   - **Pod-level (HPA):** `minReplicas: 2`, `maxReplicas: 10`, target CPU `70%` / Memory `80%`.
   - **Node-level (Cluster Autoscaler):** `minCount: 2`, `maxCount: 6` on `systempool`.

---

## Phase 7: Secure Patient Data Management & Database Setup
**Objective:** Deploy resilient, encrypted Azure SQL Database with TDE, Geo-Replication, and automated backups.

1. **Transparent Data Encryption (TDE):** Enabled at database creation (`Microsoft.Sql/servers/databases/transparentDataEncryption`), upgraded to Customer-Managed Key (CMK) stored in Azure Key Vault.
2. **End-to-End Encryption:**
   - **In Transit:** `minimalTlsVersion: '1.2'`, Private Endpoint only (`publicNetworkAccess: Disabled`).
   - **At Rest (Double Encryption):** Azure SQL TDE + application-level **AES-256-GCM** encryption on sensitive EHR payloads (`app/backend/src/utils/encryption.js`).
3. **Active Geo-Replication & Backups:** Continuous replication from **East US** to **West US 2** (`sql-healthcloud-prod-dr`), paired with Geo-Redundant automated backups and Long-Term Retention (LTR) for 7-year HIPAA record retention.

---

## Phase 8: Management and Governance
**Objective:** Enforce cloud policies, maintain security posture, and govern cloud spending.

1. **Azure Policy & Blueprints:** Enforce allowed regions (GDPR data residency), deny public IPs on PaaS databases, and require mandatory cost-center tags.
2. **Azure Cost Management:** Configured automated monthly budget (`budget-healthcloud-prod`) triggering email alerts at **80% actual spend** and **100% forecasted spend**.
3. **Azure Advisor:** Automated weekly review of High Availability, Security, Performance, and Cost right-sizing recommendations.
