# The Instagram posting timer (docs/social.md): tradereye sets one-time EventBridge Scheduler wake-ups (tr-*, NOT managed
# here: tradereye creates and deletes them) that run this Lambda, which calls tradereye's /api/social/tick.
# Code: ../social-timer/index.mjs (change it, then terraform apply).

data "archive_file" "social_timer" {
  type        = "zip"
  source_file = "${path.module}/../social-timer/index.mjs"
  output_path = "${path.module}/.build/social-timer.zip"
}

resource "aws_iam_role" "social_timer" {
  name = "tradereye-social-timer-role-gcf7ea8o"
  path = "/service-role/"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_policy" "awslambdabasicexecutionrole_cf79c7c4_467b_4967_ba19_0780ec2893bd" {
  name = "AWSLambdaBasicExecutionRole-cf79c7c4-467b-4967-ba19-0780ec2893bd"
  path = "/service-role/"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "logs:CreateLogGroup"
      Resource = "arn:aws:logs:${var.region}:${local.account_id}:*"
      }, {
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = ["arn:aws:logs:${var.region}:${local.account_id}:log-group:/aws/lambda/tradereye-social-timer:*"]
    }]
  })
}

resource "aws_iam_role_policy_attachment" "role_social_timer_awslambdabasicexecutionrole_cf79c7c4_467b_4967_ba19_0780ec2893bd" {
  role       = aws_iam_role.social_timer.name
  policy_arn = aws_iam_policy.awslambdabasicexecutionrole_cf79c7c4_467b_4967_ba19_0780ec2893bd.arn
}

resource "aws_cloudwatch_log_group" "social_timer" {
  name              = "/aws/lambda/tradereye-social-timer"
  retention_in_days = 0 # never expire (as it was made)
}

resource "aws_lambda_function" "social_timer" {
  function_name    = "tradereye-social-timer"
  role             = aws_iam_role.social_timer.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  architectures    = ["arm64"]
  memory_size      = 128
  timeout          = 120
  filename         = data.archive_file.social_timer.output_path
  source_code_hash = data.archive_file.social_timer.output_base64sha256

  environment {
    variables = {
      TICK_URL    = "https://tradereye.candlesbeforecubicles.com/api/social/tick"
      CRON_SECRET = var.cron_secret
    }
  }
}

# The role EventBridge Scheduler uses to run the Lambda (SOCIAL_TIMER_ROLE_ARN in Vercel).
resource "aws_iam_role" "social_timer_scheduler" {
  name = "tradereye-scheduler"
  path = "/"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "scheduler.amazonaws.com" }
      Condition = { StringEquals = { "aws:SourceAccount" = local.account_id } }
    }]
  })
}

resource "aws_iam_role_policy" "role_social_timer_scheduler_invoke_social_timer" {
  name = "invoke-social-timer"
  role = aws_iam_role.social_timer_scheduler.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = [aws_lambda_function.social_timer.arn, "${aws_lambda_function.social_timer.arn}:*"]
    }]
  })
}

# The daily pull for Socials -> Analysis (docs/social.md): 07:00 IST, before the market opens. Same Lambda and same
# Scheduler role as the posting timer; the input tells /api/social/tick to pull numbers instead of posting.
resource "aws_scheduler_schedule" "social_metrics" {
  name                         = "tradereye-social-metrics"
  group_name                   = "default"
  schedule_expression          = "cron(0 7 * * ? *)"
  schedule_expression_timezone = "Asia/Kolkata"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.social_timer.arn
    role_arn = aws_iam_role.social_timer_scheduler.arn
    input    = jsonencode({ job = "metrics" })

    retry_policy {
      maximum_event_age_in_seconds = 3600
      maximum_retry_attempts       = 2
    }
  }
}

# (23 Dec 2026) The day's Instagram post and stories (docs/automation.md): 16:00 and 16:30 IST, Monday to Friday. Same Lambda
# and role; /api/social/tick starts scripts/posts.ts on the tradereye machine, which posts only on a day with trades and
# never twice (so 16:30 only sends what 16:00 missed). Asia/Kolkata has no daylight saving: the times never move.
resource "aws_scheduler_schedule" "daily_posts" {
  name                         = "tradereye-daily-posts"
  group_name                   = "default"
  schedule_expression          = "cron(0,30 16 ? * MON-FRI *)"
  schedule_expression_timezone = "Asia/Kolkata"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.social_timer.arn
    role_arn = aws_iam_role.social_timer_scheduler.arn
    input    = jsonencode({ job = "posts" })

    retry_policy {
      maximum_event_age_in_seconds = 600
      maximum_retry_attempts       = 2
    }
  }
}
