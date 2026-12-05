# skills

A collection of reusable agent skills, setup guides, GitHub Actions workflows, and configuration references for development tools.

## Contents

- [terminal/ghostty.md](terminal/ghostty.md) — Complete guide to install and configure Ghostty terminal with Powerlevel10k, autosuggestions, syntax highlighting, and the Catppuccin theme. Covers macOS, Linux, and Windows.
- [Skills/README.md](Skills/README.md) — Index of reusable skills for backend development and software architecture.

## Installation

```powershell
pnpx skills add elrefai99/use --skill="*"
```

To install all skills globally:

```powershell
pnpx skills add elrefai99/use --skill="*" -g
```

Learn more about the CLI usage at [skills](https://github.com/vercel-labs/skills).

## GitHub Actions Workflows

Reusable CI/CD workflow templates located in [`.github/workflows/`](.github/workflows/).

| Workflow | File | Description |
|----------|------|-------------|
| **Test Build** | [`test-build.yml`](.github/workflows/test-build.yml) | Builds a TypeScript project using pnpm on every push |
| **Auto Release** | [`release.yml`](.github/workflows/release.yml) | Creates a GitHub Release automatically when a `v*.*.*` tag is pushed |
| **Deploy to EC2** | [`push-ec2.yml`](.github/workflows/push-ec2.yml) | Deploys to EC2 via SSH on push to `live` or `dev` branches |
| **Deploy to ECS** | [`push-ecs.yml`](.github/workflows/push-ecs.yml) | Builds a Docker image and pushes to AWS ECR on push to `live` |
| **Push to Docker Hub** | [`push-docker-hub.yml`](.github/workflows/push-docker-hub.yml) | Builds and pushes a Docker image to Docker Hub on push to `live` |
| **S3 Backup** | [`push-s3.yml`](.github/workflows/push-s3.yml) | Zips the project and uploads to S3 on push to `live` |
| **Discord Notify** | [`notify.discord.yml`](.github/workflows/notify.discord.yml) | Sends a Discord webhook notification on every push |

## License

See [LICENSE](LICENSE).
