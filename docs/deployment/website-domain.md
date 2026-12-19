# GitHub Pages with Cloudflare DNS

The site is published from the main branch by GitHub Actions. The default address is https://justypixels.github.io/Vekko-Chat/. A custom hostname serves this static website only. Keep the chat API, WebSocket, TURN and media DNS records separate.

## Connect a subdomain

For example, to use `chat.example.com` when Cloudflare manages `example.com`:

1. In the repository owner's GitHub account settings, open Pages and add the domain for verification. In Cloudflare DNS, add the exact TXT name and value GitHub provides, then verify it on GitHub. Retain the TXT record.
2. In [Vekko-Chat → Settings → Pages](https://github.com/JustyPixels/Vekko-Chat/settings/pages), enter `chat.example.com` under **Custom domain** and save. Use only the hostname. The Actions deployment does not need a CNAME file.
3. In Cloudflare, select the zone, open **DNS → Records → Add record** and choose **CNAME**. Enter `chat` as the name and `justypixels.github.io` as the target. Set TTL to Auto and choose **DNS only** for certificate provisioning. Do not include a protocol or repository path. Avoid wildcard DNS records and choose an unused hostname.
4. Run `Resolve-DnsName chat.example.com -Type CNAME`. Wait for GitHub's DNS check and certificate, then enable **Enforce HTTPS**. This can take up to 24 hours.
5. Test the website and download links. Replace the default site address in the repository homepages, READMEs, sitemap, identity metadata and discovery files. Keep relative CSS and asset links.

For an apex domain, follow GitHub's current A/AAAA or flattened CNAME guidance. Do not overwrite existing records serving another application.

[GitHub verification](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages) · [GitHub custom domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) · [Cloudflare records](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/)
