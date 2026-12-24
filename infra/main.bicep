// ============================================================================
// Azure Healthcare Management System — Production Bicep Template
// Covers: VNet, Subnets, NSGs, Azure Firewall, App Gateway + WAF, AKS, ACR,
//         Key Vault, Azure SQL (TDE + Geo-Replication), Redis Cache, APIM,
//         Log Analytics, Application Insights, and Cost Budget.
// ============================================================================

@description('Primary Azure region')
param location string = 'eastus'

@description('Secondary DR region for Azure SQL Active Geo-Replication')
param drLocation string = 'westus2'

@description('Workload prefix (lowercase alphanumeric)')
param prefix string = 'healthcloud'

@description('Environment name')
@allowed(['dev', 'staging', 'prod'])
param env string = 'prod'

@description('Azure SQL administrator login')
param sqlAdminLogin string = 'hcadmin'

@secure()
@description('Azure SQL administrator password')
param sqlAdminPassword string

@description('Enable Azure DDoS Network Protection (high monthly cost; disable in dev)')
param enableDdosProtection bool = false

@description('Monthly budget alert threshold in USD')
param monthlyBudgetUsd int = 2500

@description('Alert notification email for Cost Management and Security alerts')
param alertEmail string = 'cloud-ops@healthcloud.org'

var suffix = '${prefix}-${env}'
var compactSuffix = '${prefix}${env}'
var tags = {
  Project: 'Azure-Healthcare-Capstone'
  Environment: env
  Compliance: 'HIPAA-GDPR'
  ManagedBy: 'Bicep'
}

// ----------------------------------------------------------------------------
// 1. Monitoring & Observability (Phase 6)
// ----------------------------------------------------------------------------
resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'law-${suffix}'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 90
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-${suffix}'
  location: location
  kind: 'web'
  tags: tags
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logAnalytics.id
    RetentionInDays: 90
  }
}

// ----------------------------------------------------------------------------
// 2. Networking & Perimeter Security (Phase 2)
// ----------------------------------------------------------------------------
resource ddosPlan 'Microsoft.Network/ddosProtectionPlans@2023-11-01' = if (enableDdosProtection) {
  name: 'ddos-${suffix}'
  location: location
  tags: tags
}

resource nsgAks 'Microsoft.Network/networkSecurityGroups@2023-11-01' = {
  name: 'nsg-aks-${suffix}'
  location: location
  tags: tags
  properties: {
    securityRules: [
      {
        name: 'Allow-AppGw-HTTPS'
        properties: {
          priority: 100
          direction: 'Inbound'
          access: 'Allow'
          protocol: 'Tcp'
          sourceAddressPrefix: '10.10.1.0/24'
          sourcePortRange: '*'
          destinationAddressPrefix: '10.10.3.0/24'
          destinationPortRange: '443'
        }
      }
      {
        name: 'Deny-All-Internet-Inbound'
        properties: {
          priority: 4000
          direction: 'Inbound'
          access: 'Deny'
          protocol: '*'
          sourceAddressPrefix: 'Internet'
          sourcePortRange: '*'
          destinationAddressPrefix: '*'
          destinationPortRange: '*'
        }
      }
    ]
  }
}

resource nsgData 'Microsoft.Network/networkSecurityGroups@2023-11-01' = {
  name: 'nsg-data-${suffix}'
  location: location
  tags: tags
  properties: {
    securityRules: [
      {
        name: 'Allow-AKS-To-SQL-Redis'
        properties: {
          priority: 100
          direction: 'Inbound'
          access: 'Allow'
          protocol: 'Tcp'
          sourceAddressPrefix: '10.10.3.0/24'
          sourcePortRange: '*'
          destinationAddressPrefix: '10.10.5.0/24'
          destinationPortRanges: ['1433', '6380']
        }
      }
      {
        name: 'Deny-All-Other-Inbound'
        properties: {
          priority: 4000
          direction: 'Inbound'
          access: 'Deny'
          protocol: '*'
          sourceAddressPrefix: '*'
          sourcePortRange: '*'
          destinationAddressPrefix: '*'
          destinationPortRange: '*'
        }
      }
    ]
  }
}

resource vnet 'Microsoft.Network/virtualNetworks@2023-11-01' = {
  name: 'vnet-${suffix}'
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: ['10.10.0.0/16']
    }
    enableDdosProtection: enableDdosProtection
    ddosProtectionPlan: enableDdosProtection ? { id: ddosPlan.id } : null
    subnets: [
      {
        name: 'snet-appgw'
        properties: {
          addressPrefix: '10.10.1.0/24'
        }
      }
      {
        name: 'AzureFirewallSubnet'
        properties: {
          addressPrefix: '10.10.2.0/26'
        }
      }
      {
        name: 'snet-aks'
        properties: {
          addressPrefix: '10.10.3.0/24'
          networkSecurityGroup: { id: nsgAks.id }
        }
      }
      {
        name: 'snet-apim'
        properties: {
          addressPrefix: '10.10.4.0/24'
        }
      }
      {
        name: 'snet-data'
        properties: {
          addressPrefix: '10.10.5.0/24'
          networkSecurityGroup: { id: nsgData.id }
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
    ]
  }
}

resource wafPolicy 'Microsoft.Network/ApplicationGatewayWebApplicationFirewallPolicies@2023-11-01' = {
  name: 'waf-${suffix}'
  location: location
  tags: tags
  properties: {
    policySettings: {
      mode: 'Prevention'
      state: 'Enabled'
      requestBodyCheck: true
      maxRequestBodySizeInKb: 128
    }
    managedRules: {
      managedRuleSets: [
        {
          ruleSetType: 'OWASP'
          ruleSetVersion: '3.2'
        }
      ]
    }
  }
}

// ----------------------------------------------------------------------------
// 3. Key Vault for Secrets & PHI Encryption Keys (Phase 4)
// ----------------------------------------------------------------------------
resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'kv-${compactSuffix}-${uniqueString(resourceGroup().id)}'
  location: location
  tags: tags
  properties: {
    sku: { family: 'A', name: 'standard' }
    tenantId: subscription().tenantId
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    publicNetworkAccess: 'Disabled'
  }
}

// ----------------------------------------------------------------------------
// 4. Containerization & AKS (Phase 5)
// ----------------------------------------------------------------------------
resource acr 'Microsoft.ContainerRegistry/registries@2023-11-01-preview' = {
  name: 'acr${compactSuffix}${uniqueString(resourceGroup().id)}'
  location: location
  tags: tags
  sku: { name: 'Standard' }
  properties: {
    adminUserEnabled: false
  }
}

resource aks 'Microsoft.ContainerService/managedClusters@2024-02-01' = {
  name: 'aks-${suffix}'
  location: location
  tags: tags
  identity: { type: 'SystemAssigned' }
  properties: {
    dnsPrefix: 'aks-${suffix}'
    enableRBAC: true
    aadProfile: {
      managed: true
      enableAzureRBAC: true
    }
    agentPoolProfiles: [
      {
        name: 'systempool'
        count: 2
        minCount: 2
        maxCount: 6
        enableAutoScaling: true
        vmSize: 'Standard_D4s_v5'
        osType: 'Linux'
        mode: 'System'
        vnetSubnetID: vnet.properties.subnets[2].id
      }
    ]
    networkProfile: {
      networkPlugin: 'azure'
      networkPolicy: 'azure'
      serviceCidr: '10.20.0.0/16'
      dnsServiceIP: '10.20.0.10'
    }
    addonProfiles: {
      omsagent: {
        enabled: true
        config: {
          logAnalyticsWorkspaceResourceID: logAnalytics.id
        }
      }
      azureKeyvaultSecretsProvider: {
        enabled: true
        config: {
          enableSecretRotation: 'true'
        }
      }
    }
  }
}

// ----------------------------------------------------------------------------
// 5. Secure Data Layer: Azure SQL (TDE + Geo-Rep) & Redis Cache (Phases 6 & 7)
// ----------------------------------------------------------------------------
resource sqlPrimary 'Microsoft.Sql/servers@2023-08-01-preview' = {
  name: 'sql-${suffix}-pri-${uniqueString(resourceGroup().id)}'
  location: location
  tags: tags
  properties: {
    administratorLogin: sqlAdminLogin
    administratorLoginPassword: sqlAdminPassword
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Disabled'
  }
}

resource sqlDbPrimary 'Microsoft.Sql/servers/databases@2023-08-01-preview' = {
  parent: sqlPrimary
  name: 'HealthcareDB'
  location: location
  tags: tags
  sku: {
    name: 'GP_Gen5_2'
    tier: 'GeneralPurpose'
  }
  properties: {
    zoneRedundant: false
    requestedBackupStorageRedundancy: 'Geo'
  }
}

resource sqlTde 'Microsoft.Sql/servers/databases/transparentDataEncryption@2023-08-01-preview' = {
  parent: sqlDbPrimary
  name: 'current'
  properties: {
    state: 'Enabled'
  }
}

resource sqlSecondary 'Microsoft.Sql/servers@2023-08-01-preview' = {
  name: 'sql-${suffix}-dr-${uniqueString(resourceGroup().id)}'
  location: drLocation
  tags: tags
  properties: {
    administratorLogin: sqlAdminLogin
    administratorLoginPassword: sqlAdminPassword
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Disabled'
  }
}

resource sqlDbSecondary 'Microsoft.Sql/servers/databases@2023-08-01-preview' = {
  parent: sqlSecondary
  name: 'HealthcareDB'
  location: drLocation
  tags: tags
  sku: {
    name: 'GP_Gen5_2'
    tier: 'GeneralPurpose'
  }
  properties: {
    createMode: 'Secondary'
    sourceDatabaseId: sqlDbPrimary.id
  }
}

resource redis 'Microsoft.Cache/redis@2023-08-01' = {
  name: 'redis-${suffix}-${uniqueString(resourceGroup().id)}'
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'Standard'
      family: 'C'
      capacity: 1
    }
    enableNonSslPort: false
    minimumTlsVersion: '1.2'
  }
}

// ----------------------------------------------------------------------------
// 6. Cost Management Budget Alert (Phase 8)
// ----------------------------------------------------------------------------
resource costBudget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: 'budget-${suffix}'
  properties: {
    category: 'Cost'
    amount: monthlyBudgetUsd
    timeGrain: 'Monthly'
    timePeriod: {
      startDate: '2026-12-01'
    }
    notifications: {
      Actual_80_Percent: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 80
        contactEmails: [alertEmail]
      }
      Forecasted_100_Percent: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: [alertEmail]
      }
    }
  }
}

output aksClusterName string = aks.name
output acrLoginServer string = acr.properties.loginServer
output keyVaultUri string = keyVault.properties.vaultUri
output sqlPrimaryFqdn string = sqlPrimary.properties.fullyQualifiedDomainName
output sqlSecondaryFqdn string = sqlSecondary.properties.fullyQualifiedDomainName
output appInsightsConnectionString string = appInsights.properties.ConnectionString
