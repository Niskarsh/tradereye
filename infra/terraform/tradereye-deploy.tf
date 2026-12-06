# Automatic deploys of the tradereye machine (tradereye-app.tf), without opening any port:
# GitHub Actions (.github/workflows/deploy.yml) asks AWS Systems Manager to run the "tradereye-deploy" command document on
# the machine; the machine's Systems Manager agent (built into the Ubuntu image) picks it up and runs
# scripts/deploy-ec2.sh as user ubuntu.
#
# The GitHub key belongs to the IAM user below, which can do one thing only: run that fixed document on that one machine
# and read the result. It cannot run any other command. Its access key is NOT managed here (made with the AWS CLI, kept
# only in GitHub secrets): see docs/hosting.md.

# --- the machine's side: lets the Systems Manager agent register and receive commands ---
resource "aws_iam_role" "tradereye_app" {
  name = "tradereye-app"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "tradereye_app_ssm" {
  role       = aws_iam_role.tradereye_app.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "tradereye_app" {
  name = "tradereye-app"
  role = aws_iam_role.tradereye_app.name
}

# --- the one command that can be run: pull main and deploy ---
resource "aws_ssm_document" "tradereye_deploy" {
  name            = "tradereye-deploy"
  document_type   = "Command"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "2.2"
    description   = "Pull main and deploy tradereye (scripts/deploy-ec2.sh), as user ubuntu"
    mainSteps = [{
      action = "aws:runShellScript"
      name   = "deploy"
      inputs = {
        timeoutSeconds = "1800"
        runCommand     = ["runuser -l ubuntu -c 'cd ~/tradereye && git pull --ff-only origin main && bash scripts/deploy-ec2.sh'"]
      }
    }]
  })
}

# --- GitHub Actions' side: may only run that document on that machine ---
resource "aws_iam_user" "tradereye_deployer" {
  name = "tradereye-deployer"
}

resource "aws_iam_user_policy" "tradereye_deployer" {
  name = "tradereye-deploy-only"
  user = aws_iam_user.tradereye_deployer.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = "ssm:SendCommand"
      Resource = [
        "arn:aws:ec2:${var.region}:${local.account_id}:instance/${aws_instance.tradereye_app.id}",
        aws_ssm_document.tradereye_deploy.arn,
      ]
      }, {
      # these two cannot be limited to one resource
      Effect   = "Allow"
      Action   = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"]
      Resource = "*"
    }]
  })
}

# for the GitHub secret TRADEREYE_INSTANCE_ID
output "tradereye_app_instance_id" {
  value = aws_instance.tradereye_app.id
}
