# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| 2.1.x | Yes |
| < 2.1 | No |

## Reporting a Vulnerability

Please **do not open a public issue** for security vulnerabilities.

Report privately through GitHub Security Advisories:

<https://github.com/halilogia/focus-3d/security/advisories/new>

Include the affected version or commit, steps to reproduce, impact, and any suggested fix. You can expect an initial acknowledgment within a few days; please allow time for a fix and coordinated disclosure before publishing details.

## Scope

Focus 3D runs entirely in the browser and ships an optional Windows launcher (`Launcher.cs` / `Launch.exe`) that serves the built app from a loopback-only HTTP server. Relevant reports include:

- path traversal or unintended file exposure in the launcher's embedded static server,
- binding the launcher server to a non-loopback interface or bypassing its single-instance guard,
- unsafe command or browser invocation in the launcher,
- accidental secret exposure in repository files, workflows, or release artifacts,
- dependency vulnerabilities in the shipped web bundle.

General bugs and feature requests belong in the public issue tracker.
