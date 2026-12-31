# Contributing to Hemium

Pick an observable behavior from the [porting inventory](docs/upstream-tests.md). Link the upstream source or issue in your change, add an assertion that exercises the behavior, and keep generated protocol tables separate from handwritten code.

## Local checks

The compiler and dependencies are pinned in `package.blood` and `package.lock`. Set `BLOOD_JOBS=2` on machines where you want to limit compiler concurrency.

```sh
blood pkg fetch --frozen
blood check --offline --frozen
blood test --offline --frozen -k "subscriptions"
bash tools/check.sh
```

The last command checks the project, runs the native tests, builds a temporary development binary and runs a loopback smoke client. To check the release build instead, use `bash tools/check.sh --release`. The script removes its temporary binary on exit.

For Linux x86-64 the [official release archive](https://github.com/anomalyco/blood/releases/download/v0.0.28/blood-0.0.28-linux-x86_64.tar.gz) has SHA-256 `6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b`. Keep the compiler, its standard library store and its bundled tools together.

## Upstream snapshots

Use a trusted, clean Appium checkout at `2d6de5e09b2faf968e8ff7f733388845f205b5c7`. Node 24+ is needed only for the maintainer scripts. The route generator imports TypeScript constant declarations from that checkout and compares their JSON representations with Appium's own frozen snapshots.

```sh
node tools/routes.mjs /path/to/appium --check
node tools/options.mjs /path/to/appium --check
node tools/inventory.mjs /path/to/appium --check
node --experimental-vm-modules tools/support-graph.mjs /path/to/appium --check
```

Omit `--check` to regenerate the files after reviewing the upstream changes. When updating the revision, update the source links and attribution in the same change.

## Review expectations

- Keep driver state isolated by session. Attach event subscriptions to their owning connection.
- Prefer tests of returned JSON, errors, observable state, and resource cleanup. A route appearing in the inspector does not establish execution support.
- Use the standard library or a pinned dependency for protocols and codecs.
- Keep build products, downloaded dependencies, device logs, and test captures out of Git.
- Document new CLI flags, compatibility gaps and important limits. Describe the checks you ran and the target platform.
