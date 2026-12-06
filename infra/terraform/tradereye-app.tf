# tradereye itself (the Next.js app), moved off Vercel in Dec 2026. A small ARM machine (t4g.small: free under AWS's
# t4g free trial while it runs) next to Trade Assistant. Nothing comes in through an open port: a Cloudflare Tunnel
# (cloudflared, outbound only) carries https://tradereye.candlesbeforecubicles.com to the app on localhost:3000, so the
# machine's public IP can change (stop/start) without breaking anything. The public IP is only there for outbound calls
# (Dhan, Claude, Google, S3, Trade Assistant) and SSH.
#
# First boot (user_data below) installs Node 22, pm2, cloudflared, 3 GB swap, clones the repo and writes ~/deploy.sh.
# The env file (~/tradereye/.env.local) and the tunnel are set up by hand once: see docs/hosting.md.
# Deploys: .github/workflows/deploy.yml -> AWS Systems Manager -> scripts/deploy-ec2.sh (tradereye-deploy.tf).

variable "my_ip_cidr" {
  description = "Your own IP for SSH into the tradereye machine, as a /32 (curl -s ifconfig.me, then add /32)"
  type        = string
}

data "aws_ami" "ubuntu_arm" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*"]
  }
}

resource "aws_security_group" "tradereye_app" {
  name        = "tradereye-app"
  description = "tradereye app machine: SSH from the owner only; web traffic arrives through the Cloudflare Tunnel"
  vpc_id      = aws_security_group.trade_assistant_sg_026e276528437867d.vpc_id

  ingress {
    description = "SSH from the owner"
    protocol    = "tcp"
    from_port   = 22
    to_port     = 22
    cidr_blocks = [var.my_ip_cidr]
  }

  egress {
    description = "everything out (Dhan, Claude, Google, S3, Cloudflare, Trade Assistant)"
    protocol    = "-1"
    from_port   = 0
    to_port     = 0
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "tradereye_app" {
  ami                         = data.aws_ami.ubuntu_arm.id
  instance_type               = "t4g.small"
  subnet_id                   = aws_instance.trade_assistant.subnet_id
  key_name                    = "trading" # the same key pair as Trade Assistant (trading.pem)
  vpc_security_group_ids      = [aws_security_group.tradereye_app.id]
  associate_public_ip_address = true
  iam_instance_profile        = aws_iam_instance_profile.tradereye_app.name # lets AWS Systems Manager run deploys (tradereye-deploy.tf)

  # "standard": never bills surplus CPU credits (the free trial covers instance hours, not surplus credits)
  credit_specification {
    cpu_credits = "standard"
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = 16 # the machine was created with 16 GB; an EBS disk can grow but never shrink
    encrypted   = true
  }

  user_data = file("${path.module}/../tradereye-app/bootstrap.sh")

  tags = { Name = "tradereye-app" }

  lifecycle {
    # a newer Ubuntu image or an edited bootstrap must not replace the running machine
    ignore_changes = [ami, user_data]
  }
}

output "tradereye_app_ssh" {
  value = "ssh -i ~/.ssh/trading.pem ubuntu@${aws_instance.tradereye_app.public_ip}"
}
