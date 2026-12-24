# Deliverable 1: Solution Architecture Document (Phase 1)

## 1. Executive Summary
**Azure HealthCloud** is a cloud-native, HIPAA- and GDPR-compliant Healthcare Management System deployed on Microsoft Azure. It enables patients, doctors, and hospital administrators to securely manage user accounts, schedule appointments, maintain encrypted Electronic Health Records (EHR), and issue digitally signed prescriptions.

The architecture follows the **Microsoft Azure Well-Architected Framework** across all five pillars: Security (Zero Trust), Reliability (Multi-AZ + Cross-Region DR), Performance Efficiency (AKS Autoscaling + Redis), Operational Excellence (IaC + CI/CD), and Cost Optimization (Right-sizing + Reserved Capacity).

---

## 2. Cloud Architecture Diagram

```mermaid
flowchart TB
    subgraph External["Users & External Edge"]
        U1["Patients / Doctors / Admins"]
        AAD["Microsoft Entra ID (Azure AD)<br/>OAuth 2.0 / OIDC + MFA + RBAC"]
        AFD["Azure Front Door + DDoS Protection"]
    end

    subgraph VNet["Azure Virtual Network (10.10.0.0/16)"]
        subgraph SubAppGW["snet-appgw (10.10.1.0/24)"]
            AGW["Application Gateway v2 + WAF (OWASP 3.2)"]
        end

        subgraph SubFW["AzureFirewallSubnet (10.10.2.0/26)"]
            FW["Azure Firewall (Egress & East-West Inspection)"]
        end

        subgraph SubAPIM["snet-apim (10.10.4.0/24)"]
            APIM["Azure API Management<br/>JWT Validation, Rate Limiting"]
        end

        subgraph SubAKS["snet-aks (10.10.3.0/24) + NSG"]
            FE["Web Portal Pods (Nginx SPA)"]
            BE["Healthcare API Pods (Node.js)"]
            HPA["AKS HPA & Cluster Autoscaler"]
        end

        subgraph SubData["snet-data (10.10.5.0/24) + NSG + Private Endpoints"]
            SQL1["Azure SQL Primary (East US)<br/>TDE + Always Encrypted"]
            REDIS["Azure Cache for Redis (TLS 1.2)"]
            KV["Azure Key Vault<br/>CMK & Secrets (RBAC)"]
        end
    end

    subgraph DR["Disaster Recovery Region (West US 2)"]
        SQL2["Azure SQL Geo-Replica<br/>Active Geo-Replication"]
    end

    subgraph Ops["DevOps, Security & Governance"]
        ACR["Azure Container Registry (ACR)"]
        MON["Azure Monitor + Log Analytics + App Insights"]
        DEF["Microsoft Defender for Cloud + Azure Policy"]
        COST["Azure Cost Management + Advisor"]
    end

    U1 -->|HTTPS TLS 1.3| AFD
    U1 -.->|Authenticate / MFA| AAD
    AFD --> AGW
    AGW --> FE
    AGW --> APIM
    APIM --> BE
    FE --> BE
    BE --> REDIS
    BE --> SQL1
    BE --> KV
    BE -.->|Egress| FW
    SQL1 ==>|Async Geo-Replication| SQL2
    ACR -.->|Pull Images| SubAKS
    SubAKS --> MON
    SQL1 --> MON
    VNet -.-> DEF
    VNet -.-> COST
```

---

## 3. System Architecture Layers

| Layer | Azure Services | Responsibility |
| :--- | :--- | :--- |
| **Global Edge & Perimeter** | Azure Front Door, Azure DDoS Protection, Application Gateway v2 + WAF | Global TLS 1.3 termination, static asset caching, DDoS mitigation, and OWASP 3.2 Web Application Firewall protection. |
| **Network Segmentation** | Azure VNet (`10.10.0.0/16`), 5 Subnets, NSGs, Azure Firewall, Private Endpoints | Strict isolation between web ingress, API gateway, AKS compute, and data tier; zero public IPs on databases or Key Vault. |
| **Identity & Access** | Microsoft Entra ID (Azure AD), Conditional Access (MFA), OAuth 2.0, OIDC, RBAC | Centralized identity provider; enforces MFA for Doctors and Admins; issues scoped JWT tokens verified by APIM and backend services. |
| **API & Compute Tier** | Azure API Management, Azure Kubernetes Service (AKS), Azure Container Registry (ACR) | Rate-limited RESTful APIs; stateless Dockerized microservices running as non-root pods with Kubernetes Network Policies. |
| **Data & Caching Tier** | Azure SQL Database (General Purpose), Azure Cache for Redis, Azure Key Vault | ACID storage for clinical data with TDE + CMK envelope encryption; sub-millisecond caching for appointments and doctor directories. |
| **Observability & Governance** | Azure Monitor, Log Analytics, Application Insights, Defender for Cloud, Azure Policy, Cost Management | End-to-end distributed tracing, HIPAA audit log retention (90+ days), continuous compliance scoring, and automated budget alerts. |

---

## 4. Security Measures for Patient Data Protection
1. **Encryption in Transit:** TLS 1.2/1.3 enforced end-to-end across Front Door, Application Gateway, APIM, AKS, Redis (`port 6380`), and Azure SQL.
2. **Encryption at Rest:** Dual-layer protection combining **Azure SQL Transparent Data Encryption (TDE)** with **AES-256-GCM application-level envelope encryption** backed by Customer-Managed Keys (CMK) in **Azure Key Vault**.
3. **Zero-Trust Identity:** No hardcoded database or Key Vault credentials. AKS pods authenticate to Azure resources via **Microsoft Entra Workload Identity / Managed Identity**.
4. **Compliance Alignment:** Automated **HIPAA/HITRUST** and **GDPR** regulatory compliance initiatives assigned via Azure Policy and tracked continuously in Microsoft Defender for Cloud.

---

## 5. High Availability & Auto-Scaling Strategy
- **Compute Scaling:** Kubernetes **Horizontal Pod Autoscaler (HPA)** scales API pods from `2` to `10` replicas when CPU exceeds 70% or memory exceeds 80%; **AKS Cluster Autoscaler** adds worker nodes (`2` to `6` VMs) when pods enter pending state.
- **Database Resilience:** Primary Azure SQL in **East US** replicates asynchronously to a readable secondary in **West US 2** (**Active Geo-Replication**), achieving **RPO < 5 seconds** and **RTO < 30 seconds** with geo-redundant automated backups (7–35 days PITR + 7-year LTR for HIPAA).
- **Zero-Downtime Releases:** Rolling updates in AKS with `readinessProbe` and `livenessProbe` on `/api/health`.

---

## 6. Cost-Optimization Approach
- **Right-Sized Compute:** Start with 2x `Standard_D4s_v5` AKS nodes and scale dynamically during peak clinic hours instead of over-provisioning 24/7.
- **Commitment Discounts:** Apply **1-Year or 3-Year Azure Reserved Instances** on steady-state AKS nodes and Azure SQL vCores (saving 30–55%).
- **Tiered Environments:** Use Dev/Test SKUs (e.g., disable DDoS Network Protection and Geo-Replication in `dev`, use Basic Redis) while keeping full resilience in `prod`.
- **Financial Governance:** Enforce mandatory resource tags (`Environment`, `CostCenter`, `Compliance`), configure **Azure Cost Management Budgets** at 80% actual / 100% forecasted thresholds, and review **Azure Advisor** recommendations weekly.
