// Settings-heavy policy (Cedar subset; see docs/cedar.md)

@id("models-allow")
permit (principal, action == Action::"model_use", resource == Resource::"claude-*");

@id("builtin-ask") @effect("ask")
permit (principal, action == Action::"builtin", resource);

@id("egress-allow")
permit (principal, action == Action::"network_egress", resource == Resource::"*.example.com");

@setting("default_model", "claude-sonnet-4.5") @replace("default_model")
@setting("model_governance.enabled", "true") @locked("model_governance.enabled")
@setting("web_tools.enabled", "true")
@setting("mcp_tools.enabled", "false")
@setting("sandbox.fs_mode", "block") @locked("sandbox.fs_mode")
@setting("sandbox.network_mode", "common_dependencies") @locked("sandbox.network_mode")
@setting("prompt_logging.enabled", "true") @locked("prompt_logging.enabled")
@setting("prompt_logging.destination", "s3://my-bucket/prompts/")
@setting("user_activity_report.enabled", "true")
@setting("user_activity_report.csv_export", "true")
@setting("user_activity_report.csv_destination", "s3://my-bucket/reports/")
@setting("user_activity_report.otel_export", "true")
@setting("user_activity_report.otel_secret_arn", "arn:aws:secretsmanager:us-east-1:111122223333:secret:otel")
@setting("user_activity_report.otel_protocol", "http/protobuf")
@setting("user_activity_report.otel_temporality", "Delta")
@setting("crew_sandbox_min_level", "strict") @locked("crew_sandbox_min_level")
@setting("credit_pool.usage_limit", "500")
