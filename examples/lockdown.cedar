@id("api-keys-deny")
forbid (principal, action == Action::"apikey_create", resource);

@id("yolo-deny")
forbid (principal, action == Action::"permission_mode", resource == Resource::"yolo");

@id("browser-admins-only-allow")
permit (principal in Group::"platform-admins-id", action == Action::"browser_use", resource);

@id("browser-others-deny")
forbid (principal, action == Action::"browser_use", resource)
unless { principal in Group::"platform-admins-id" };

@id("filesystem-ask") @effect("ask")
permit (principal, action in Action::"filesystem", resource);

@id("workflows-deny")
forbid (principal, action == Action::"fs_write", resource == Resource::"**/.github/workflows/**")
unless { principal in Group::"release-managers-id" || principal == User::"ci-user-id" };

@id("egress-allow")
permit (principal, action == Action::"network_egress", resource in [Resource::"*.example.com", Resource::"api.internal.test"]);
