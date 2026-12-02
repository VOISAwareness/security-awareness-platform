# The Lambda deploy role (GitHubActionsLambdaDeployRole) was made by hand and
# stays that way; deploy-lambda.yml assumes it to ship the code of the five
# functions in legacy_lambdas.tf. This adds one inline policy to it so each
# deploy can also publish a numbered version and point the function's "live"
# alias at it (phase 4b-3; docs/runbooks/rollback.md), as Terraform does for
# its own functions.
#
# Like changes to the Terraform role, this is applied from a terminal: the
# Terraform role may only change roles named after this project.
#   cd infra/terraform && AWS_PROFILE=vshield terraform plan / apply

locals {
  legacy_deploy_functions = [
    for name in keys(local.legacy_lambdas) :
    "arn:aws:lambda:${local.region}:${local.account_id}:function:${var.name_prefix}-${name}"
  ]
}

resource "aws_iam_role_policy" "lambda_deploy_versions" {
  name = "publish-versions-and-move-live"
  role = "GitHubActionsLambdaDeployRole"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "PublishAndMoveLive"
      Effect = "Allow"
      Action = [
        "lambda:GetFunction",
        "lambda:GetFunctionConfiguration",
        "lambda:PublishVersion",
        "lambda:GetAlias",
        "lambda:UpdateAlias",
      ]
      # the five functions, their versions and their aliases
      Resource = concat(local.legacy_deploy_functions, [for arn in local.legacy_deploy_functions : "${arn}:*"])
    }]
  })
}
