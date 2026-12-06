$ErrorActionPreference = 'Stop'
$path = $env:WORKSPACEX_RECEIPT_ACL_PATH
$sidType = [System.Security.Principal.SecurityIdentifier]
$owner = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$security = [System.Security.AccessControl.DirectorySecurity]::new()
$security.SetOwner($owner)
$security.SetAccessRuleProtection($true, $false)
$security.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
  $owner, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow'))
$directory = [System.IO.Directory]::CreateDirectory($path, $security)
if ($directory.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'reparse point' }
$actual = $directory.GetAccessControl()
if (-not $actual.AreAccessRulesProtected -or $actual.GetOwner($sidType) -ne $owner) { throw 'unsafe owner or inheritance' }
foreach ($rule in $actual.GetAccessRules($true, $true, $sidType)) {
  if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference -ne $owner) { throw 'unexpected access rule' }
}
