resource "aws_s3_bucket" "site" {
  bucket = var.bucket_name

  # The bucket only holds build output that CI can re-upload, so allow destroy to empty it.
  force_destroy = true
}

resource "aws_s3_bucket_ownership_controls" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# Public reads come from the bucket policy, so only policy-based public access is allowed.
resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_website_configuration" "site" {
  bucket = aws_s3_bucket.site.id

  index_document {
    suffix = "index.html"
  }

  error_document {
    key = "index.html"
  }
}

data "aws_iam_policy_document" "public_read" {
  statement {
    sid       = "PublicReadGetObject"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }
  }
}

resource "aws_s3_bucket_policy" "public_read" {
  bucket = aws_s3_bucket.site.id
  policy = data.aws_iam_policy_document.public_read.json

  # S3 rejects a public policy until the public access block allows it.
  depends_on = [aws_s3_bucket_public_access_block.site]
}

# Deploy identity for GitHub Actions. Its access key is created outside Terraform
# so the secret never lands in Terraform state.
resource "aws_iam_user" "deployer" {
  name = var.deploy_user_name
}

data "aws_iam_policy_document" "deploy" {
  statement {
    sid       = "ListSiteBucket"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.site.arn]
  }

  statement {
    sid       = "ManageSiteObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]
  }
}

resource "aws_iam_user_policy" "deploy" {
  name   = "deploy-site"
  user   = aws_iam_user.deployer.name
  policy = data.aws_iam_policy_document.deploy.json
}
