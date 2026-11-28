output "bucket_name" {
  description = "Set as the S3_BUCKET repository variable."
  value       = aws_s3_bucket.site.bucket
}

output "aws_region" {
  description = "Set as the AWS_REGION repository variable."
  value       = var.aws_region
}

output "website_url" {
  description = "Set as the SITE_URL repository variable."
  value       = "http://${aws_s3_bucket_website_configuration.site.website_endpoint}"
}

output "deploy_user_name" {
  description = "IAM user whose access key goes into the AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY secrets."
  value       = aws_iam_user.deployer.name
}

output "create_access_key_command" {
  description = "Run once to create the deploy user's access key."
  value       = "aws iam create-access-key --user-name ${aws_iam_user.deployer.name}"
}
