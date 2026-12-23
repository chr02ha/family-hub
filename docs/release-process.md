# Release and Home Assistant update process

This document covers the two repositories involved in an add-on update:

- App source and release tags: [chr02ha/family-hub](https://github.com/chr02ha/family-hub)
- Home Assistant add-on manifest and packaging: [chr02ha/family-hub-addon](https://github.com/chr02ha/family-hub-addon)

## Version relationship

Use stable semantic version tags with a leading `v`, for example `v0.1.2`. A release tag in the app repository identifies the exact source the add-on image builds. The add-on manifest keeps its own `family_hub/config.yaml` `version` field, without the leading `v`; Home Assistant reads that manifest version to decide whether an update is available.

The add-on Dockerfile clones the app tag matching its manifest version. A new app release alone does not immediately change the add-on manifest, and Home Assistant does not install an update automatically.

## Publish an app version

1. Finish code changes through the normal PR and CI process. Release from the validated commit on `main`.
2. Create a GitHub Release in `chr02ha/family-hub` with a tag such as `v0.1.3`, targeting that validated commit. Include concise user-facing release notes.
3. In `chr02ha/family-hub-addon`, run the **Sync Family Hub release** workflow manually if an update should be offered immediately. It also checks for stable release tags on its scheduled hourly run.
4. Confirm the workflow completed successfully and that `family_hub/config.yaml` now has the matching version without `v` (for example `0.1.3`). The sync workflow commits the manifest change to the add-on repository's `main`.
5. Refresh/check the add-on repository in Home Assistant. Supervisor should then show an update for installed older versions. The user still chooses when to install it.

## What the sync does

The add-on workflow discovers the newest stable app tag and updates only the add-on version manifest. The add-on Dockerfile uses Supervisor's `BUILD_VERSION` to clone `v${BUILD_VERSION}` from the app repo, then builds the web app and backend image. The app release and add-on manifest version therefore must match.

A failed or skipped sync does not invalidate the app release; it means the add-on manifest may still advertise the previous version. Check the workflow run, tag format, and manifest version. Do not edit the manifest to a version whose app tag does not exist: the add-on image build would fail.

## Release checklist

- [ ] App release tag has the `vMAJOR.MINOR.PATCH` form and points at the validated `main` commit.
- [ ] Release notes describe user-visible changes.
- [ ] Add-on sync workflow succeeded.
- [ ] Add-on `family_hub/config.yaml` version matches the tag with the leading `v` removed.
- [ ] Home Assistant repository refresh exposes the update; installation remains a user action.

For add-on install and recovery details, see [operations.md](operations.md). For code checks and PR rules, see [contributing.md](contributing.md).
