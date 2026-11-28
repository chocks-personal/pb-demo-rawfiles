# Non-secret settings for the production site. CI passes this file to terraform plan.
# The bucket name must be globally unique and start with "pb-demo-calculator-".
aws_region  = "us-east-1"
bucket_name = "pb-demo-calculator-site-chocks"
