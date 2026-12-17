// Engineering policy (Cedar subset; see docs/cedar.md)

@id("model-use-allow")
permit (principal, action == Action::"model_use", resource == Resource::"claude-*");

@id("models-deny-opus-for-contractors")
forbid (principal in Group::"contractors-id", action == Action::"model_use", resource == Resource::"claude-opus-*");

@id("web-search-ask") @effect("ask")
permit (principal, action == Action::"web_search", resource);

@id("shell-ask") @effect("ask")
permit (principal, action == Action::"shell", resource);

@id("shell-deny-destructive")
forbid (principal, action == Action::"shell", resource in [Resource::"rm -rf *", Resource::"sudo *"]);

@id("secrets-deny")
forbid (principal, action == Action::"fs_read", resource == Resource::"**/.env")
unless { resource == Resource::"**/.env.example" };

@id("git-push-ask") @effect("ask")
permit (principal, action == Action::"shell", resource == Resource::"git push *")
when { !(principal in Group::"release-managers-id") && principal != User::"bot-user-id" };

// Settings: annotations that are not followed by a policy
@setting("default_model", "claude-sonnet-4.5") @replace("default_model")
@setting("model_governance.enabled", "true")
@setting("sandbox.fs_mode", "block") @locked("sandbox.fs_mode")
@setting("sandbox.network_mode", "default_blocked") @locked("sandbox.network_mode")
@setting("prompt_logging.enabled", "true")
@setting("prompt_logging.destination", "s3://my-bucket/prompts/")
@setting("crew_sandbox_min_level", "standard")
