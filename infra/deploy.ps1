<#
.SYNOPSIS
    Automated Azure deployment script for the Healthcare Management System Capstone.
#>
param(
    [string]$ResourceGroup = "rg-healthcloud-prod",
    [string]$Location = "eastus",
    [string]$SqlPassword = $(throw "Pass -SqlPassword securely or via Azure Key Vault")
)

$ErrorActionPreference = "Stop"

Write-Host "1. Creating Resource Group $ResourceGroup in $Location..." -ForegroundColor Cyan
az group create --name $ResourceGroup --location $Location --tags Compliance=HIPAA-GDPR

Write-Host "2. Validating & Deploying Bicep Infrastructure..." -ForegroundColor Cyan
az deployment group create `
    --resource-group $ResourceGroup `
    --template-file ./main.bicep `
    --parameters ./parameters.prod.json `
    --parameters sqlAdminPassword=$SqlPassword

Write-Host "3. Attaching ACR to AKS and fetching cluster credentials..." -ForegroundColor Cyan
$aksName = az aks list -g $ResourceGroup --query "[0].name" -o tsv
$acrName = az acr list -g $ResourceGroup --query "[0].name" -o tsv
az aks update -g $ResourceGroup -n $aksName --attach-acr $acrName
az aks get-credentials -g $ResourceGroup -n $aksName --overwrite-existing

Write-Host "4. Building & Pushing Docker Images to ACR ($acrName)..." -ForegroundColor Cyan
az acr build --registry $acrName --image healthcare-backend:v1 ../app/backend
az acr build --registry $acrName --image healthcare-frontend:v1 ../app/frontend

Write-Host "5. Applying Kubernetes Manifests (Namespace, Deployments, HPA, NetworkPolicy, Ingress)..." -ForegroundColor Cyan
kubectl apply -f ../k8s/namespace.yaml
kubectl apply -f ../k8s/network-policy.yaml
kubectl apply -f ../k8s/backend-deployment.yaml
kubectl apply -f ../k8s/frontend-deployment.yaml
kubectl apply -f ../k8s/ingress.yaml

Write-Host "Deployment complete! Run 'kubectl get pods,hpa,ingress -n healthcare' to inspect." -ForegroundColor Green
