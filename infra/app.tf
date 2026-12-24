locals {
  data_bucket = "arn:aws:s3:::athlete-data-${var.account_id}"
}

data "aws_apigatewayv2_api" "athlete" {
  api_id = var.api_id
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/aws/lambda/athlete-app"
  retention_in_days = 14
}

resource "aws_dynamodb_table" "athlete" {
  name                        = "athlete-data"
  billing_mode                = "PAY_PER_REQUEST"
  deletion_protection_enabled = true
  hash_key                    = "pk"
  range_key                   = "sk"

  attribute {
    name = "pk"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = true
  }

  lifecycle {
    prevent_destroy = true
  }
}

data "aws_iam_policy_document" "assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "app" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.app.arn}:*"]
  }

  statement {
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
    ]
    resources = [aws_dynamodb_table.athlete.arn]
  }

  statement {
    actions = ["ssm:GetParameter"]
    resources = [
      "arn:aws:ssm:${var.region}:${var.account_id}:parameter/athlete/*",
      "arn:aws:ssm:${var.region}:${var.account_id}:parameter/clients/google/*",
      "arn:aws:ssm:${var.region}:${var.account_id}:parameter/clients/strava/*",
    ]
  }

  statement {
    actions   = ["ssm:PutParameter", "ssm:DeleteParameter"]
    resources = ["arn:aws:ssm:${var.region}:${var.account_id}:parameter/athlete/users/*"]
  }

  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${local.data_bucket}/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [local.data_bucket]
  }
}

resource "aws_iam_role" "app" {
  name                 = "athlete-app"
  assume_role_policy   = data.aws_iam_policy_document.assume.json
  permissions_boundary = "arn:aws:iam::${var.account_id}:policy/athlete-boundary"
}

resource "aws_iam_role_policy" "app" {
  name   = "athlete-app"
  role   = aws_iam_role.app.id
  policy = data.aws_iam_policy_document.app.json
}

data "archive_file" "app" {
  type        = "zip"
  source_dir  = "${path.module}/../src"
  output_path = "${path.module}/build/app.zip"
  excludes    = ["**/__pycache__/**", "**/*.pyc"]
}

resource "aws_lambda_function" "app" {
  function_name    = "athlete-app"
  role             = aws_iam_role.app.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "athlete.handler.handler"
  filename         = data.archive_file.app.output_path
  source_code_hash = data.archive_file.app.output_base64sha256
  memory_size      = 1024
  timeout          = 29

  environment {
    variables = {
      BASE_URL    = "https://athlete.tonton.company"
      TABLE_NAME  = aws_dynamodb_table.athlete.name
      DATA_BUCKET = "athlete-data-${var.account_id}"
    }
  }

  depends_on = [aws_cloudwatch_log_group.app, aws_iam_role_policy.app]
}

resource "aws_lambda_permission" "api" {
  statement_id  = "AllowApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.app.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${data.aws_apigatewayv2_api.athlete.execution_arn}/*/*"
}

resource "aws_apigatewayv2_integration" "app" {
  api_id                 = var.api_id
  integration_type       = "AWS_PROXY"
  integration_method     = "POST"
  integration_uri        = aws_lambda_function.app.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "app" {
  api_id    = var.api_id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.app.id}"
}
