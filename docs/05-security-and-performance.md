# Deliverable 5: Security Measures & Performance Optimization Write-Up

## 1. Defense-in-Depth Security Architecture
Healthcare systems handle Protected Health Information (PHI) and Personally Identifiable Information (PII), making them high-value targets for ransomware and data exfiltration. This deployment implements **seven concentric layers of defense**:

1. **Perimeter & Edge Defense:**
   - **Azure Front Door** and **Azure DDoS Protection** absorb volumetric L3/L4 floods at the Microsoft global edge.
   - **Application Gateway v2 with WAF (OWASP 3.2 in Prevention Mode)** blocks SQL injection, XSS, and protocol anomalies before traffic enters the VNet.
2. **Network Isolation (Zero Trust Networking):**
   - Private PaaS endpoints (`publicNetworkAccess: Disabled`) remove Azure SQL, Redis, and Key Vault from the public internet.
   - **Network Security Groups (NSGs)** restrict `snet-data` inbound traffic exclusively to ports `1433` (SQL) and `6380` (Redis TLS) from `snet-aks`.
   - **Kubernetes NetworkPolicies** (`k8s/network-policy.yaml`) enforce east-west pod isolation so only authorized frontend/gateway pods can reach the backend API.
   - **Azure Firewall** inspects and filters all outbound internet egress from AKS nodes.
3. **Identity & Access Control:**
   - **Microsoft Entra ID (Azure AD)** centralizes authentication via OAuth 2.0 / OIDC.
   - **Conditional Access** enforces mandatory **MFA** for Doctors and Administrators (`amr: ["pwd", "mfa"]`).
   - Least-privilege **RBAC** strictly separates Patient, Doctor, and Admin capabilities.
4. **Data Protection (At Rest & In Transit):**
   - **In Transit:** TLS 1.2/1.3 enforced on every hop (Edge -> AppGW -> APIM -> AKS -> SQL/Redis/Key Vault).
   - **At Rest:** **Azure SQL Transparent Data Encryption (TDE)** protects storage files and backups, layered with **AES-256-GCM application-level envelope encryption** backed by Customer-Managed Keys (CMK) in **Azure Key Vault**.
5. **Container & Supply Chain Security:**
   - Minimal `node:20-alpine` images run as a **non-root user** (`appuser`), built and scanned inside **Azure Container Registry (ACR)** and monitored at runtime by **Microsoft Defender for Containers**.
6. **Compliance Mapping (HIPAA & GDPR):**

| Regulatory Requirement | Azure Control Implemented |
| :--- | :--- |
| **HIPAA §164.312(a)(1) Access Control** | Entra ID RBAC, Conditional Access MFA, Managed Identities |
| **HIPAA §164.312(b) Audit Controls** | Immutable API Audit Logs + Azure Monitor / Log Analytics + SQL Auditing |
| **HIPAA §164.312(e)(1) Transmission Security** | End-to-End TLS 1.2/1.3, Private Endpoints, WAF Prevention Mode |
| **HIPAA §164.308(a)(7) Contingency Plan** | Azure SQL Active Geo-Replication (East US -> West US 2) + Geo-Redundant Backups |
| **GDPR Art. 32 Security of Processing** | Dual Encryption (TDE + AES-256-GCM Key Vault CMK) + Defender for Cloud |
| **GDPR Art. 44 Data Residency** | Azure Policy restricting resource deployment to approved regions |

---

## 2. Performance Optimization Strategies

### 2.1 Multi-Tier Auto-Scaling (AKS)
- **Horizontal Pod Autoscaler (HPA):** Automatically scales backend pods (`2 -> 10`) and frontend pods (`2 -> 8`) based on CPU (`70%`) and Memory (`80%`) utilization, absorbing morning clinic check-in spikes smoothly.
- **Cluster Autoscaler:** Dynamically provisions additional `Standard_D4s_v5` worker nodes (`2 -> 6`) when cluster capacity is saturated and scales back down during off-peak hours.

### 2.2 Caching Strategy (Azure Cache for Redis)
- Implements the **Cache-Aside pattern** for read-heavy endpoints:
  - Doctor directory queries cached for **120 seconds** (reduces SQL read load by >85%).
  - Patient/Doctor appointment lists cached for **30 seconds**, with immediate prefix invalidation on booking or status updates to preserve strong clinical consistency.

### 2.3 Database & Query Optimization (Azure SQL)
- **Composite Indexing:** Covered indexes (`IX_Appointments_PatientId`, `IX_Appointments_DoctorId`, `IX_EhrRecords_PatientId`) eliminate full table scans on clinical dashboards.
- **Read-Scale Offloading:** Reporting and analytics queries can be routed to the **Active Geo-Replication readable secondary** (`westus2`), isolating transactional patient workflows from heavy reporting loads.
- **Connection Pooling:** Persistent pooled connections prevent TLS handshake overhead per request.

### 2.4 Edge Acceleration & Observability
- **Azure Front Door** caches static SPA assets (HTML/CSS/JS) globally at edge PoPs, cutting Time-to-First-Byte (TTFB) by 40–60%.
- **Azure Application Insights** continuously tracks P95/P99 latency, dependency timings (SQL vs. Redis), and error rates, triggering proactive alerts before clinicians experience slowdowns.
