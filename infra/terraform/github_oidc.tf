# GitHub's sign-in to AWS (OpenID Connect): lets the workflows on main assume
# their roles without stored keys. The free account's was made by hand
# (var.create_github_oidc_provider = false); a new account gets it here. Its
# ARN is the same either way, so the roles' trust policies don't change.

resource "aws_iam_openid_connect_provider" "github" {
  count          = var.create_github_oidc_provider ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}
