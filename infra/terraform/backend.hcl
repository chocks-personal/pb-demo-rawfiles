# Where Terraform keeps its state. CI creates this private, versioned bucket on first use.
# The bucket name must be globally unique and start with "pb-demo-calculator-".
bucket       = "pb-demo-calculator-tfstate-chocks"
key          = "site/terraform.tfstate"
region       = "us-east-1"
encrypt      = true
use_lockfile = true
