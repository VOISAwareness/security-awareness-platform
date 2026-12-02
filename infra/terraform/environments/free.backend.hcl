# Where the free account's Terraform state lives (the same as versions.tf).
bucket       = "security-awareness-poc-satyajit-2026"
key          = "terraform/state/poc.tfstate"
region       = "ap-south-1"
encrypt      = true
use_lockfile = true
