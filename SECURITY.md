# Security Policy

## Supported Versions

InfraLab is under active development and has not established stable, versioned releases yet.

| Version | Security updates |
| --- | --- |
| `main` | Supported |

Security fixes are applied to the current `main` branch. Until versioned releases are published, no older commit or snapshot is guaranteed to receive security updates.

## Reporting a Vulnerability

Please report suspected vulnerabilities privately through GitHub Security Advisories:

https://github.com/souravsviswajith/infralab.github.io/security/advisories/new

Do not open a public issue or include credentials, tokens, private user data, or exploit details in a public discussion.

Include, where possible:
- Affected commit, version, component, or workflow.
- Impact and security boundary affected.
- Reproduction steps or a minimal proof of concept.
- Relevant logs with secrets and personal data removed.

The maintainers will acknowledge reports as soon as practical, investigate severity and impact, and coordinate a fix and disclosure with the reporter. Please allow time for remediation before public disclosure.

## Credential Handling

- Never commit API keys, access tokens, service-account keys, passwords, or private certificates.
- Keep local credentials in ignored files or a secret manager.
- Use least-privilege permissions and restrict API keys by application and API wherever supported.
- Treat any credential exposed in a public repository or conversation as compromised; revoke or rotate it at the issuing provider.
- Removing a credential from the latest branch does not remove it from Git history and does not revoke it.
