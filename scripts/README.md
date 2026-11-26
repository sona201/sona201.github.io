# 构建与检查脚本

当前写作与部署流程见 [docs/publishing.md](../docs/publishing.md)。本目录只保留 GitHub Actions 发布流程使用的两个检查脚本：

- `public_privacy.py`：扫描源码、构建产物和 `.zip` 归档中的凭据模式、符号链接，以及 `config/public-privacy-policy.json` 中记录的已撤下文件/文本指纹。默认不强制要求新图片逐张登记；如需严格校验全部二进制资产，可附加 `--strict-assets`。
- `site_checks.py`：离线检查 Hugo 构建产物中的站内链接、资源、RSS、sitemap 和搜索索引，并在 CI 中生成 `build-info.json` 与 `site-manifest.json`。

## 常用命令

```sh
python3 -m unittest discover -s tests -v
python3 scripts/public_privacy.py check
TZ=UTC hugo --cleanDestinationDir
python3 scripts/site_checks.py check --site public --base-url https://sona201.github.io/
python3 scripts/public_privacy.py check --site public
```
