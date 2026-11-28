output "bucket_name" {
  description = "Bucket the deploy job uploads the site to."
  value       = aws_s3_bucket.site.bucket
}

output "aws_region" {
  description = "Region the site bucket lives in."
  value       = var.aws_region
}

output "website_url" {
  description = "Public address of the site."
  value       = "http://${aws_s3_bucket_website_configuration.site.website_endpoint}"
}
