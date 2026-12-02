# Where production's Terraform state lives: a bucket in Vodafone's account,
# created once by hand before the first init (versioned, encrypted, private):
#   aws s3api create-bucket --bucket <name> --create-bucket-configuration LocationConstraint=ap-south-1
#   aws s3api put-bucket-versioning --bucket <name> --versioning-configuration Status=Enabled
# These values replace the ones in versions.tf at `terraform init`.
bucket       = "CHANGE-ME-vshield-prod-terraform-state"
key          = "terraform/state/prod.tfstate"
region       = "ap-south-1"
encrypt      = true
use_lockfile = true
