# Upstream unit-test inventory

Appium 4.2.0 has 170 TypeScript unit-test files under `packages/*/test/unit`. 169 have related Hemium tests. One suite is marked **Open**.

A link identifies the closest Blood tests for a behavior in the upstream suite. It makes no claim about complete case coverage or passing the original TypeScript suite. One Blood test can exercise several cases, and several upstream files can share the same Blood test.

The [original unit results](unit-results.md) list selected TypeScript tests run against Blood. The [compatibility notes](compatibility.md) distinguish server features, library code and gaps. Regenerate this index with `tools/inventory.mjs` as described in [CONTRIBUTING.md](../CONTRIBUTING.md).

## appium

| Appium suite | Related Blood tests |
| --- | --- |
| [`appiumdriver`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/appiumdriver.spec.ts) | [umbrella](../tests/umbrella_tests.blood), [engine](../tests/engine_tests.blood), [sessions](../tests/sessions_tests.blood), [driver_lifecycle](../tests/driver_lifecycle_tests.blood), [driver_lane](../tests/driver_lane_tests.blood), [features](../tests/features_tests.blood), [backend](../tests/backend_tests.blood), [android](../tests/android_tests.blood) |
| [`bidi/commands`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bidi/commands.spec.ts) | [bidi](../tests/bidi_tests.blood), [plugins](../tests/plugins_tests.blood), [plugin_hooks](../tests/plugin_hooks_tests.blood), [command_history](../tests/command_history_tests.blood), [strict_fake](../tests/strict_fake_tests.blood) |
| [`bidi/event-delivery`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bidi/event-delivery.spec.ts) | [websocket](../tests/websocket_tests.blood), [bidi](../tests/bidi_tests.blood), [subscriptions](../tests/subscriptions_tests.blood), [relay_subscriptions](../tests/relay_subscriptions_tests.blood), [event_delivery](../tests/event_delivery_tests.blood) |
| [`bidi/event-routing`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bidi/event-routing.spec.ts) | [websocket](../tests/websocket_tests.blood), [bidi](../tests/bidi_tests.blood), [subscriptions](../tests/subscriptions_tests.blood), [relay_subscriptions](../tests/relay_subscriptions_tests.blood), [event_delivery](../tests/event_delivery_tests.blood) |
| [`bidi/events`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bidi/events.spec.ts) | [websocket](../tests/websocket_tests.blood), [bidi](../tests/bidi_tests.blood), [subscriptions](../tests/subscriptions_tests.blood), [relay_subscriptions](../tests/relay_subscriptions_tests.blood), [event_delivery](../tests/event_delivery_tests.blood) |
| [`bidi/flow-control`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bidi/flow-control.spec.ts) | [subscriptions](../tests/subscriptions_tests.blood), [subscription_groups](../tests/subscription_groups_tests.blood), [websocket](../tests/websocket_tests.blood), [relay_subscriptions](../tests/relay_subscriptions_tests.blood), [event_delivery](../tests/event_delivery_tests.blood) |
| [`bidi/forwarded-subscriptions`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bidi/forwarded-subscriptions.spec.ts) | [subscriptions](../tests/subscriptions_tests.blood), [subscription_groups](../tests/subscription_groups_tests.blood), [relay_subscriptions](../tests/relay_subscriptions_tests.blood), [event_delivery](../tests/event_delivery_tests.blood) |
| [`bidi/upstream`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bidi/upstream.spec.ts) | [upstream](../tests/upstream_tests.blood) |
| [`bootstrap/appium-initializer`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/appium-initializer.spec.ts) | [startup](../tests/startup_tests.blood), [schema](../tests/schema_tests.blood), [config](../tests/config_tests.blood) |
| [`bootstrap/config-file-fixtures`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/config-file-fixtures.spec.ts) | [config](../tests/config_tests.blood), [cli_parser](../tests/cli_parser_tests.blood), [yml](../tests/yml_tests.blood) |
| [`bootstrap/config-file`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/config-file.spec.ts) | [config](../tests/config_tests.blood), [cli_parser](../tests/cli_parser_tests.blood), [startup](../tests/startup_tests.blood), [yml](../tests/yml_tests.blood) |
| [`bootstrap/main-helpers`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/main-helpers.spec.ts) | [startup](../tests/startup_tests.blood) |
| [`bootstrap/node-helpers`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/node-helpers.spec.ts) | [environment](../tests/environment_tests.blood) |
| [`bootstrap/startup-config`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/bootstrap/startup-config.spec.ts) | [config](../tests/config_tests.blood), [cli_parser](../tests/cli_parser_tests.blood), [startup](../tests/startup_tests.blood), [yml](../tests/yml_tests.blood) |
| [`cli/cli`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/cli/cli.spec.ts) | [startup](../tests/startup_tests.blood), [extensions](../tests/extensions_tests.blood), [extension_cli](../tests/extension_cli_tests.blood) |
| [`cli/extension`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/cli/extension.spec.ts) | [startup](../tests/startup_tests.blood), [extensions](../tests/extensions_tests.blood), [extension_cli](../tests/extension_cli_tests.blood) |
| [`cli/schema-args`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/cli/schema-args.spec.ts) | [schema](../tests/schema_tests.blood), [schema_args](../tests/schema_args_tests.blood) |
| [`cli/setup-command`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/cli/setup-command.spec.ts) | [packages](../tests/packages_tests.blood), [extension_cli](../tests/extension_cli_tests.blood) |
| [`doctor`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/doctor.spec.ts) | [startup](../tests/startup_tests.blood), [extensions](../tests/extensions_tests.blood), [extension_cli](../tests/extension_cli_tests.blood) |
| [`extension/driver-config`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/driver-config.spec.ts) | [extensions](../tests/extensions_tests.blood), [manifest](../tests/manifest_tests.blood), [extension_cli](../tests/extension_cli_tests.blood), [extension_config](../tests/extension_config_tests.blood) |
| [`extension/extension-command`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/extension-command.spec.ts) | [extension_commands](../tests/extension_commands_tests.blood), [extension_cli](../tests/extension_cli_tests.blood), [driver_prefix](../tests/driver_prefix_tests.blood) |
| [`extension/extension-config`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/extension-config.spec.ts) | [extensions](../tests/extensions_tests.blood), [manifest](../tests/manifest_tests.blood), [extension_cli](../tests/extension_cli_tests.blood), [extension_config](../tests/extension_config_tests.blood) |
| [`extension/import-paths`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/import-paths.spec.ts) | [packages](../tests/packages_tests.blood) |
| [`extension/manifest-migrations`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/manifest-migrations.spec.ts) | [extensions](../tests/extensions_tests.blood), [manifest](../tests/manifest_tests.blood), [extension_cli](../tests/extension_cli_tests.blood), [extension_config](../tests/extension_config_tests.blood) |
| [`extension/manifest-validator`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/manifest-validator.spec.ts) | [extensions](../tests/extensions_tests.blood), [manifest](../tests/manifest_tests.blood), [extension_cli](../tests/extension_cli_tests.blood), [extension_config](../tests/extension_config_tests.blood) |
| [`extension/manifest`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/manifest.spec.ts) | [extensions](../tests/extensions_tests.blood), [manifest](../tests/manifest_tests.blood), [extension_cli](../tests/extension_cli_tests.blood), [extension_config](../tests/extension_config_tests.blood) |
| [`extension/package-changed`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/package-changed.spec.ts) | [packages](../tests/packages_tests.blood) |
| [`extension/plugin-config`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/extension/plugin-config.spec.ts) | [extensions](../tests/extensions_tests.blood), [manifest](../tests/manifest_tests.blood), [extension_cli](../tests/extension_cli_tests.blood), [extension_config](../tests/extension_config_tests.blood) |
| [`helpers/build`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/helpers/build.spec.ts) | [startup](../tests/startup_tests.blood) |
| [`helpers/capability`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/helpers/capability.spec.ts) | [caps](../tests/caps_tests.blood), [cap_validation](../tests/cap_validation_tests.blood) |
| [`insecure-features`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/insecure-features.spec.ts) | [policy](../tests/policy_tests.blood), [features](../tests/features_tests.blood) |
| [`inspector-commands`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/inspector-commands.spec.ts) | [inspector](../tests/inspector_tests.blood), [android_inspector](../tests/android_inspector_tests.blood) |
| [`logger`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/logger.spec.ts) | [logging](../tests/logging_tests.blood), [file_log](../tests/file_log_tests.blood), [server](../tests/server_tests.blood) |
| [`logsink`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/logsink.spec.ts) | [logging](../tests/logging_tests.blood), [file_log](../tests/file_log_tests.blood), [server](../tests/server_tests.blood) |
| [`parser`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/parser.spec.ts) | [config](../tests/config_tests.blood), [cli_parser](../tests/cli_parser_tests.blood), [startup](../tests/startup_tests.blood), [yml](../tests/yml_tests.blood) |
| [`schema/arg-spec`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/schema/arg-spec.spec.ts) | [schema](../tests/schema_tests.blood), [schema_args](../tests/schema_args_tests.blood) |
| [`schema/cli-args`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/schema/cli-args.spec.ts) | [schema](../tests/schema_tests.blood), [schema_args](../tests/schema_args_tests.blood) |
| [`schema/cli-transformers`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/schema/cli-transformers.spec.ts) | [schema](../tests/schema_tests.blood), [schema_args](../tests/schema_args_tests.blood) |
| [`schema/format-errors`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/schema/format-errors.spec.ts) | [schema](../tests/schema_tests.blood), [schema_args](../tests/schema_args_tests.blood) |
| [`schema/schema`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/schema/schema.spec.ts) | [schema](../tests/schema_tests.blood), [schema_args](../tests/schema_args_tests.blood) |
| [`utils/env-resolution`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/env-resolution.spec.ts) | [environment](../tests/environment_tests.blood) |
| [`utils/env`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/env.spec.ts) | [environment](../tests/environment_tests.blood) |
| [`utils/hash`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/hash.spec.ts) | [logging](../tests/logging_tests.blood) |
| [`utils/manifest-lock`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/manifest-lock.spec.ts) | [packages](../tests/packages_tests.blood) |
| [`utils/npm-registry`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/npm-registry.spec.ts) | [registry](../tests/registry_tests.blood), [npm_plan](../tests/npm_plan_tests.blood) |
| [`utils/npm`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/npm.spec.ts) | [registry](../tests/registry_tests.blood), [npm_plan](../tests/npm_plan_tests.blood) |
| [`utils/object`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/object.spec.ts) | [objects](../tests/objects_tests.blood), [object_paths](../tests/object_paths_tests.blood) |
| [`utils/package-json`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/package-json.spec.ts) | [packages](../tests/packages_tests.blood) |
| [`utils/read-package`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/appium/test/unit/utils/read-package.spec.ts) | [packages](../tests/packages_tests.blood) |

## archward

| Appium suite | Related Blood tests |
| --- | --- |
| [`analysis/boundaries`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/analysis/boundaries.spec.ts) | [archward_model](../tests/archward_model_tests.blood) |
| [`analysis/cycles`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/analysis/cycles.spec.ts) | [archward](../tests/archward_tests.blood) |
| [`analysis/exports`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/analysis/exports.spec.ts) | [archward_imports](../tests/archward_imports_tests.blood) |
| [`analysis/graph`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/analysis/graph.spec.ts) | [archward](../tests/archward_tests.blood) |
| [`analysis/model`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/analysis/model.spec.ts) | [archward_model](../tests/archward_model_tests.blood) |
| [`analysis/package-imports`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/analysis/package-imports.spec.ts) | [archward_imports](../tests/archward_imports_tests.blood) |
| [`baseline`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/baseline.spec.ts) | [archward_report](../tests/archward_report_tests.blood) |
| [`config`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/config.spec.ts) | [archward](../tests/archward_tests.blood) |
| [`init/derive`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/init/derive.spec.ts) | [archward_init](../tests/archward_init_tests.blood) |
| [`report`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/report.spec.ts) | [archward_report](../tests/archward_report_tests.blood) |
| [`workspaces`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/archward/test/unit/workspaces.spec.ts) | [archward_model](../tests/archward_model_tests.blood) |

## base-driver

| Appium suite | Related Blood tests |
| --- | --- |
| [`basedriver/app-cache`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/app-cache.spec.ts) | [policy](../tests/policy_tests.blood), [appcache](../tests/appcache_tests.blood) |
| [`basedriver/app-url-rules`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/app-url-rules.spec.ts) | [policy](../tests/policy_tests.blood), [appcache](../tests/appcache_tests.blood) |
| [`basedriver/capabilities`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/capabilities.spec.ts) | [caps](../tests/caps_tests.blood), [cap_validation](../tests/cap_validation_tests.blood) |
| [`basedriver/capability-timeouts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/capability-timeouts.spec.ts) | [timeouts](../tests/timeouts_tests.blood), [settings](../tests/settings_tests.blood), [cap_validation](../tests/cap_validation_tests.blood) |
| [`basedriver/capability`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/capability.spec.ts) | [caps](../tests/caps_tests.blood), [cap_validation](../tests/cap_validation_tests.blood) |
| [`basedriver/command-timeout`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/command-timeout.spec.ts) | [timeouts](../tests/timeouts_tests.blood), [sessions](../tests/sessions_tests.blood), [plugins](../tests/plugins_tests.blood), [plugin_hooks](../tests/plugin_hooks_tests.blood) |
| [`basedriver/commands/bidi-user-contexts`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/commands/bidi-user-contexts.spec.ts) | [bidi](../tests/bidi_tests.blood), [contexts](../tests/contexts_tests.blood) |
| [`basedriver/commands/bidi`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/commands/bidi.spec.ts) | [bidi](../tests/bidi_tests.blood), [contexts](../tests/contexts_tests.blood) |
| [`basedriver/commands/event`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/commands/event.spec.ts) | [events](../tests/events_tests.blood), [command_queue](../tests/command_queue_tests.blood), [command_history](../tests/command_history_tests.blood) |
| [`basedriver/commands/find`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/commands/find.spec.ts) | [elements](../tests/elements_tests.blood), [android_commands](../tests/android_commands_tests.blood) |
| [`basedriver/commands/log`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/commands/log.spec.ts) | [events](../tests/events_tests.blood), [command_queue](../tests/command_queue_tests.blood), [command_history](../tests/command_history_tests.blood) |
| [`basedriver/configure-app`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/configure-app.spec.ts) | [archive](../tests/archive_tests.blood), [archive_stream](../tests/archive_stream_tests.blood), [appcache](../tests/appcache_tests.blood), [startup](../tests/startup_tests.blood) |
| [`basedriver/device-settings`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/device-settings.spec.ts) | [timeouts](../tests/timeouts_tests.blood), [settings](../tests/settings_tests.blood), [cap_validation](../tests/cap_validation_tests.blood) |
| [`basedriver/download-auth`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/download-auth.spec.ts) | [transfer](../tests/transfer_tests.blood) |
| [`basedriver/driver`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/driver.spec.ts) | [base_driver](../tests/base_driver_tests.blood), [sessions](../tests/sessions_tests.blood), [engine](../tests/engine_tests.blood) |
| [`basedriver/env-proxy`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/env-proxy.spec.ts) | [policy](../tests/policy_tests.blood), [appcache](../tests/appcache_tests.blood) |
| [`basedriver/extension-core`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/extension-core.spec.ts) | [events](../tests/events_tests.blood), [plugins](../tests/plugins_tests.blood), [plugin_hooks](../tests/plugin_hooks_tests.blood) |
| [`basedriver/helpers`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/helpers.spec.ts) | [helpers](../tests/helpers_tests.blood) |
| [`basedriver/ipc`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/ipc.spec.ts) | [events](../tests/events_tests.blood), [plugins](../tests/plugins_tests.blood), [plugin_hooks](../tests/plugin_hooks_tests.blood) |
| [`basedriver/queue-cancellation`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/queue-cancellation.spec.ts) | [events](../tests/events_tests.blood), [command_queue](../tests/command_queue_tests.blood), [command_history](../tests/command_history_tests.blood) |
| [`basedriver/timeout`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/basedriver/timeout.spec.ts) | [timeouts](../tests/timeouts_tests.blood), [settings](../tests/settings_tests.blood), [cap_validation](../tests/cap_validation_tests.blood) |
| [`protocol/bidi-commands`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/bidi-commands.spec.ts) | [inspector](../tests/inspector_tests.blood), [bidi](../tests/bidi_tests.blood) |
| [`protocol/errors`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/errors.spec.ts) | [errors](../tests/errors_tests.blood) |
| [`protocol/helpers`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/helpers.spec.ts) | [payload](../tests/payload_tests.blood) |
| [`protocol/idempotency`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/idempotency.spec.ts) | [middleware](../tests/middleware_tests.blood), [protocols](../tests/protocols_tests.blood), [driver_lane](../tests/driver_lane_tests.blood) |
| [`protocol/params`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/params.spec.ts) | [payload](../tests/payload_tests.blood) |
| [`protocol/route-handler`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/route-handler.spec.ts) | [engine](../tests/engine_tests.blood), [routes](../tests/routes_tests.blood), [protocols](../tests/protocols_tests.blood) |
| [`protocol/routes-w3c`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/routes-w3c.spec.ts) | [routes](../tests/routes_tests.blood) |
| [`protocol/routes`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/routes.spec.ts) | [routes](../tests/routes_tests.blood) |
| [`protocol/session`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/session.spec.ts) | [sessions](../tests/sessions_tests.blood), [engine](../tests/engine_tests.blood) |
| [`protocol/validators`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/protocol/validators.spec.ts) | [payload](../tests/payload_tests.blood) |
| [`utils`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/utils.spec.ts) | [objects](../tests/objects_tests.blood), [object_paths](../tests/object_paths_tests.blood) |
| [`wd-proxy/proxy`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/wd-proxy/proxy.spec.ts) | [proxy](../tests/proxy_tests.blood), [proxy_response](../tests/proxy_response_tests.blood), [backend](../tests/backend_tests.blood) |
| [`wd-proxy/url`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-driver/test/unit/wd-proxy/url.spec.ts) | [proxy](../tests/proxy_tests.blood), [proxy_response](../tests/proxy_response_tests.blood), [backend](../tests/backend_tests.blood) |

## base-plugin

| Appium suite | Related Blood tests |
| --- | --- |
| [`plugin`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/base-plugin/test/unit/plugin.spec.ts) | [plugins](../tests/plugins_tests.blood), [plugin_hooks](../tests/plugin_hooks_tests.blood) |

## docutils

| Appium suite | Related Blood tests |
| --- | --- |
| [`builder`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/builder.spec.ts) | [docutils](../tests/docutils_tests.blood) |
| [`deploy`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/deploy.spec.ts) | [docutils](../tests/docutils_tests.blood) |
| [`find-python`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/find-python.spec.ts) | [docutils](../tests/docutils_tests.blood) |
| [`fs`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/fs.spec.ts) | [docutils_config](../tests/docutils_config_tests.blood) |
| [`init`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/init.spec.ts) | [docutils](../tests/docutils_tests.blood) |
| [`mkdocs-installed`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/mkdocs-installed.spec.ts) | [docutils](../tests/docutils_tests.blood) |
| [`scaffold`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/scaffold.spec.ts) | [docutils_config](../tests/docutils_config_tests.blood) |
| [`site`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/site.spec.ts) | [docutils](../tests/docutils_tests.blood) |
| [`util`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/util.spec.ts) | [docutils](../tests/docutils_tests.blood) |
| [`validate`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/docutils/test/unit/validate.spec.ts) | [docutils_validate](../tests/docutils_validate_tests.blood) |

## driver-test-support

| Appium suite | Related Blood tests |
| --- | --- |
| [`index`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/driver-test-support/test/unit/index.spec.ts) | [network](../tests/network_tests.blood) |

## execute-driver-plugin

| Appium suite | Related Blood tests |
| --- | --- |
| [`child-env`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/child-env.spec.ts) | [execute](../tests/execute_tests.blood) |
| [`execute-child`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/execute-child.spec.ts) | [execute](../tests/execute_tests.blood) |
| [`host`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/host.spec.ts) | [execute](../tests/execute_tests.blood) |
| [`plugin`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/plugin.spec.ts) | [plugins](../tests/plugins_tests.blood), [execute](../tests/execute_tests.blood) |
| [`vm-host-binding`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/execute-driver-plugin/test/unit/vm-host-binding.spec.ts) | Open |

## fake-driver

| Appium suite | Related Blood tests |
| --- | --- |
| [`command-timeout`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-driver/test/unit/command-timeout.spec.ts) | [sessions](../tests/sessions_tests.blood), [plugins](../tests/plugins_tests.blood) |
| [`driver`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-driver/test/unit/driver.spec.ts) | [fake](../tests/fake_tests.blood), [fake_commands](../tests/fake_commands_tests.blood), [elements](../tests/elements_tests.blood), [selectors](../tests/selectors_tests.blood), [contexts](../tests/contexts_tests.blood), [fixture](../tests/fixture_tests.blood), [strict_fake](../tests/strict_fake_tests.blood) |

## fake-plugin

| Appium suite | Related Blood tests |
| --- | --- |
| [`command-timeout`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-plugin/test/unit/command-timeout.spec.ts) | [plugins](../tests/plugins_tests.blood), [plugin_hooks](../tests/plugin_hooks_tests.blood), [engine](../tests/engine_tests.blood), [sessions](../tests/sessions_tests.blood) |
| [`plugin`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/fake-plugin/test/unit/plugin.spec.ts) | [plugins](../tests/plugins_tests.blood), [plugin_hooks](../tests/plugin_hooks_tests.blood), [engine](../tests/engine_tests.blood), [sessions](../tests/sessions_tests.blood) |

## http-server

| Appium suite | Related Blood tests |
| --- | --- |
| [`express/middleware`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/http-server/test/unit/express/middleware.spec.ts) | [middleware](../tests/middleware_tests.blood), [server](../tests/server_tests.blood), [express_middleware](../tests/express_middleware_tests.blood) |
| [`express/reject-foreign-host`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/http-server/test/unit/express/reject-foreign-host.spec.ts) | [middleware](../tests/middleware_tests.blood), [server](../tests/server_tests.blood), [express_middleware](../tests/express_middleware_tests.blood) |
| [`express/server`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/http-server/test/unit/express/server.spec.ts) | [http_server](../tests/http_server_tests.blood), [server](../tests/server_tests.blood), [wire](../tests/wire_tests.blood), [config](../tests/config_tests.blood) |
| [`express/websocket-upgrade`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/http-server/test/unit/express/websocket-upgrade.spec.ts) | [websocket](../tests/websocket_tests.blood), [middleware](../tests/middleware_tests.blood), [express_middleware](../tests/express_middleware_tests.blood) |
| [`host-upgrade`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/http-server/test/unit/host-upgrade.spec.ts) | [middleware](../tests/middleware_tests.blood), [server](../tests/server_tests.blood), [express_middleware](../tests/express_middleware_tests.blood) |
| [`network`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/http-server/test/unit/network.spec.ts) | [network](../tests/network_tests.blood) |

## images-plugin

| Appium suite | Related Blood tests |
| --- | --- |
| [`finder`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/images-plugin/test/unit/finder.spec.ts) | [images](../tests/images_tests.blood), [image_finder](../tests/image_finder_tests.blood), [image_search](../tests/image_search_tests.blood), [image_compare](../tests/image_compare_tests.blood), [image_features](../tests/image_features_tests.blood), [driver_images](../tests/driver_images_tests.blood), [image_wait](../tests/image_wait_tests.blood) |
| [`image-element`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/images-plugin/test/unit/image-element.spec.ts) | [images](../tests/images_tests.blood), [image_finder](../tests/image_finder_tests.blood), [driver_images](../tests/driver_images_tests.blood) |
| [`plugin`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/images-plugin/test/unit/plugin.spec.ts) | [images](../tests/images_tests.blood), [image_finder](../tests/image_finder_tests.blood), [image_search](../tests/image_search_tests.blood), [image_compare](../tests/image_compare_tests.blood), [image_features](../tests/image_features_tests.blood), [driver_images](../tests/driver_images_tests.blood), [image_wait](../tests/image_wait_tests.blood) |

## logger

| Appium suite | Related Blood tests |
| --- | --- |
| [`basic`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/logger/test/unit/basic.spec.ts) | [logging](../tests/logging_tests.blood) |
| [`display`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/logger/test/unit/display.spec.ts) | [logging](../tests/logging_tests.blood) |
| [`preprocessor`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/logger/test/unit/preprocessor.spec.ts) | [logging](../tests/logging_tests.blood) |
| [`utils`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/logger/test/unit/utils.spec.ts) | [logging](../tests/logging_tests.blood) |

## opencv

| Appium suite | Related Blood tests |
| --- | --- |
| [`opencv`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/opencv/test/unit/opencv.spec.ts) | [opencv](../tests/opencv_tests.blood), [images](../tests/images_tests.blood), [image_compare](../tests/image_compare_tests.blood), [image_features](../tests/image_features_tests.blood), [image_search](../tests/image_search_tests.blood) |

## relaxed-caps-plugin

| Appium suite | Related Blood tests |
| --- | --- |
| [`plugin`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/relaxed-caps-plugin/test/unit/plugin.spec.ts) | [caps](../tests/caps_tests.blood), [cap_validation](../tests/cap_validation_tests.blood) |

## storage-plugin

| Appium suite | Related Blood tests |
| --- | --- |
| [`concurrent-upload`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/storage-plugin/test/unit/concurrent-upload.spec.ts) | [uploads](../tests/uploads_tests.blood), [storage](../tests/storage_tests.blood) |
| [`first-upload`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/storage-plugin/test/unit/first-upload.spec.ts) | [uploads](../tests/uploads_tests.blood), [storage](../tests/storage_tests.blood) |
| [`plugin`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/storage-plugin/test/unit/plugin.spec.ts) | [uploads](../tests/uploads_tests.blood), [storage](../tests/storage_tests.blood) |
| [`storage`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/storage-plugin/test/unit/storage.spec.ts) | [uploads](../tests/uploads_tests.blood), [storage](../tests/storage_tests.blood) |

## strongbox

| Appium suite | Related Blood tests |
| --- | --- |
| [`base-item`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/strongbox/test/unit/base-item.spec.ts) | [strongbox](../tests/strongbox_tests.blood) |
| [`strongbox-windows`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/strongbox/test/unit/strongbox-windows.spec.ts) | [strongbox](../tests/strongbox_tests.blood) |
| [`strongbox`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/strongbox/test/unit/strongbox.spec.ts) | [strongbox](../tests/strongbox_tests.blood) |

## support

| Appium suite | Related Blood tests |
| --- | --- |
| [`console`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/console.spec.ts) | [console](../tests/console_tests.blood) |
| [`fs-move`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/fs-move.spec.ts) | [filesystem](../tests/filesystem_tests.blood) |
| [`fs-mv`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/fs-mv.spec.ts) | [filesystem](../tests/filesystem_tests.blood) |
| [`fs`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/fs.spec.ts) | [filesystem](../tests/filesystem_tests.blood) |
| [`index`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/index.spec.ts) | [support_api](../tests/support_api_tests.blood) |
| [`internal/base64-encode-stream`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/base64-encode-stream.spec.ts) | [base64_stream](../tests/base64_stream_tests.blood) |
| [`internal/http-upload`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/http-upload.spec.ts) | [transfer](../tests/transfer_tests.blood) |
| [`internal/layering`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/layering.spec.ts) | [support_api](../tests/support_api_tests.blood) |
| [`internal/move-operation`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/move-operation.spec.ts) | [filesystem](../tests/filesystem_tests.blood) |
| [`internal/plist-values`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/plist-values.spec.ts) | [plist](../tests/plist_tests.blood), [support](../tests/support_tests.blood) |
| [`internal/walker`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/walker.spec.ts) | [filesystem](../tests/filesystem_tests.blood) |
| [`internal/write-queue`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/write-queue.spec.ts) | [file_queue](../tests/file_queue_tests.blood) |
| [`internal/zip-entry-sink`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/zip-entry-sink.spec.ts) | [archive](../tests/archive_tests.blood), [archive_stream](../tests/archive_stream_tests.blood), [archive_writer](../tests/archive_writer_tests.blood) |
| [`internal/zip-entry-writer`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/zip-entry-writer.spec.ts) | [archive](../tests/archive_tests.blood), [archive_stream](../tests/archive_stream_tests.blood), [archive_writer](../tests/archive_writer_tests.blood) |
| [`internal/zip-extractor`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/zip-extractor.spec.ts) | [archive](../tests/archive_tests.blood), [archive_stream](../tests/archive_stream_tests.blood), [archive_writer](../tests/archive_writer_tests.blood) |
| [`internal/zip-stream-parser-folders`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/zip-stream-parser-folders.spec.ts) | [archive](../tests/archive_tests.blood), [archive_stream](../tests/archive_stream_tests.blood), [archive_writer](../tests/archive_writer_tests.blood) |
| [`internal/zip-stream-parser`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/internal/zip-stream-parser.spec.ts) | [archive](../tests/archive_tests.blood), [archive_stream](../tests/archive_stream_tests.blood), [archive_writer](../tests/archive_writer_tests.blood) |
| [`logger/logger-force`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/logger/logger-force.spec.ts) | [logging](../tests/logging_tests.blood) |
| [`logger/logger-normal`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/logger/logger-normal.spec.ts) | [logging](../tests/logging_tests.blood) |
| [`logger/logger-test`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/logger/logger-test.spec.ts) | [logging](../tests/logging_tests.blood) |
| [`net`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/net.spec.ts) | [network](../tests/network_tests.blood) |
| [`node`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/node.spec.ts) | [system](../tests/system_tests.blood) |
| [`plist`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/plist.spec.ts) | [plist](../tests/plist_tests.blood), [support](../tests/support_tests.blood) |
| [`system`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/system.spec.ts) | [system](../tests/system_tests.blood) |
| [`tempdir`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/tempdir.spec.ts) | [system](../tests/system_tests.blood) |
| [`timing`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/timing.spec.ts) | [support](../tests/support_tests.blood) |
| [`util-lock-guard`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/util-lock-guard.spec.ts) | [file_queue](../tests/file_queue_tests.blood) |
| [`util`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/support/test/unit/util.spec.ts) | [support](../tests/support_tests.blood), [support_util](../tests/support_util_tests.blood) |

## universal-xml-plugin

| Appium suite | Related Blood tests |
| --- | --- |
| [`attr-map`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/universal-xml-plugin/test/unit/attr-map.spec.ts) | [xml](../tests/xml_tests.blood), [xpath](../tests/xpath_tests.blood) |
| [`node-map`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/universal-xml-plugin/test/unit/node-map.spec.ts) | [xml](../tests/xml_tests.blood), [xpath](../tests/xpath_tests.blood) |
| [`plugin`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/universal-xml-plugin/test/unit/plugin.spec.ts) | [xml](../tests/xml_tests.blood), [xpath](../tests/xpath_tests.blood), [sessions](../tests/sessions_tests.blood) |
| [`source`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/universal-xml-plugin/test/unit/source.spec.ts) | [xml](../tests/xml_tests.blood), [xpath](../tests/xpath_tests.blood) |
| [`xpath`](https://github.com/appium/appium/blob/2d6de5e09b2faf968e8ff7f733388845f205b5c7/packages/universal-xml-plugin/test/unit/xpath.spec.ts) | [xml](../tests/xml_tests.blood), [xpath](../tests/xpath_tests.blood) |
