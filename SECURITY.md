# Security policy

Family Hub handles household information and connects to Home Assistant. Please report suspected vulnerabilities privately through GitHub's private vulnerability reporting feature, if enabled. If unavailable, contact the maintainer through the GitHub profile and request a private channel. Do not publish credentials, access tokens, household data, or unredacted logs in public issues.

Include the affected version/commit, deployment type, impact, prerequisites, reproducible steps, and redacted logs.

Security-sensitive areas include authentication and authorization, Home Assistant access, MCP credentials/scopes, network boundaries, backup/restore, and file handling. See [the production security baseline](docs/security-baseline-m1.md).

The Home Assistant add-on is the primary managed deployment. Direct kiosk access is intended for a trusted local network; do not expose its HTTP port to the public Internet.
