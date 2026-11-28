variable "aws_region" {
  description = "AWS region for the bucket."
  type        = string
  default     = "us-east-1"
}

variable "bucket_name" {
  description = "Globally unique S3 bucket name for the site."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$", var.bucket_name))
    error_message = "bucket_name must be 3-63 characters of lowercase letters, digits, dots and hyphens."
  }
}

variable "project_name" {
  description = "Used for tagging resources."
  type        = string
  default     = "pb-demo-calculator"
}

variable "deploy_user_name" {
  description = "Name of the IAM user GitHub Actions deploys as."
  type        = string
  default     = "pb-demo-calculator-deployer"
}
