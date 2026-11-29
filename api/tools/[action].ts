import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function resolveAction(req: any): string {
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname.replace(/\/+$/, '').toLowerCase();
    if (pathname === '/api/app-metadata') return 'app-metadata';
    if (pathname === '/api/diagnostics') return 'diagnostics';
    if (pathname === '/api/facebook-preview') return 'facebook-preview';
    if (pathname === '/api/file-proxy') return 'file-proxy';
    if (pathname === '/api/health-news-rss') return 'health-news-rss';
    if (pathname === '/api/image-proxy') return 'image-proxy';
  } catch {
    // ignore URL parse error
  }
  const raw = req.query?.action;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase();
  if (Array.isArray(raw) && raw[0]) return String(raw[0]).trim().toLowerCase();
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname;
    const parts = pathname.split('/').filter(Boolean);
    const toolsIdx = parts.indexOf('tools');
    if (toolsIdx >= 0) {
      return parts.slice(toolsIdx + 1).join('/').toLowerCase();
    }
    return (parts[parts.length - 1] || '').toLowerCase();
  } catch {
    return '';
  }
}

function getJsonBody(req: any): Record<string, any> {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? req.body : {};
}

/* -------------------------------------------------------------------------- */
/* 1. App Metadata Extractor                                                  */
/* -------------------------------------------------------------------------- */

interface IconCandidate {
  url: string;
  score: number;
  source: string;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  } else if (ipVersion === 6) {
    if (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd')
    ) {
      return true;
    }
  }
  return false;
}

function normalizeTargetUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (isBlockedHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function decodeHtmlEntitiesMeta(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tagStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tagStr)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntitiesMeta(val);
  }
  return attrs;
}

function resolveUrlSafely(rawHref: string, baseUrl: string): string | null {
  const clean = String(rawHref || '').trim();
  if (!clean || clean.startsWith('javascript:')) return null;
  if (clean.startsWith('data:image/')) return clean;
  try {
    const resolved = new URL(clean, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    if (isBlockedHostname(resolved.hostname)) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function parseSizeScore(sizesAttr?: string): number {
  if (!sizesAttr) return 0;
  if (sizesAttr.toLowerCase() === 'any') return 260;
  let maxDim = 0;
  const matches = sizesAttr.matchAll(/(\d+)\s*x\s*(\d+)/gi);
  for (const m of matches) {
    const w = Number(m[1]) || 0;
    const h = Number(m[2]) || 0;
    maxDim = Math.max(maxDim, Math.min(w, h));
  }
  return maxDim;
}

function extractAppMetadataFromHtml(html: string, finalUrl: string) {
  const headSlice = html.slice(0, 300_000);
  const candidates: IconCandidate[] = [];

  const pushCandidate = (rawHref: string, baseScore: number, source: string, sizesAttr?: string) => {
    const absUrl = resolveUrlSafely(rawHref, finalUrl);
    if (!absUrl) return;
    let score = baseScore + Math.min(parseSizeScore(sizesAttr), 512);
    const lowerUrl = absUrl.toLowerCase();
    if (lowerUrl.endsWith('.svg') || lowerUrl.includes('.svg?')) score += 120;
    else if (lowerUrl.endsWith('.png') || lowerUrl.includes('.png?')) score += 80;
    else if (lowerUrl.endsWith('.webp') || lowerUrl.includes('.webp?')) score += 60;
    else if (lowerUrl.endsWith('.ico') || lowerUrl.includes('.ico?')) score -= 30;
    candidates.push({ url: absUrl, score, source });
  };

  let manifestHref = '';
  const linkTags = headSlice.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const attrs = parseAttributes(tag);
    const rel = (attrs.rel || '').toLowerCase();
    const href = attrs.href || '';
    if (!href || !rel) continue;

    if (rel.includes('apple-touch-icon')) {
      pushCandidate(href, 500, 'apple-touch-icon', attrs.sizes);
    } else if (rel === 'icon' || rel === 'shortcut icon' || /\bicon\b/.test(rel)) {
      pushCandidate(href, 380, rel, attrs.sizes);
    } else if (rel.includes('fluid-icon') || rel.includes('mask-icon')) {
      pushCandidate(href, 300, rel, attrs.sizes);
    } else if (rel === 'manifest' && !manifestHref) {
      manifestHref = resolveUrlSafely(href, finalUrl) || '';
    }
  }

  let ogSiteName = '';
  let appNameMeta = '';
  let ogTitle = '';
  const metaTags = headSlice.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const attrs = parseAttributes(tag);
    const prop = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    const content = attrs.content || '';
    if (!prop || !content) continue;

    if (prop === 'og:site_name' && !ogSiteName) {
      ogSiteName = content;
    } else if (prop === 'application-name' && !appNameMeta) {
      appNameMeta = content;
    } else if ((prop === 'og:title' || prop === 'twitter:title') && !ogTitle) {
      ogTitle = content;
    } else if (prop === 'msapplication-tileimage') {
      pushCandidate(content, 420, 'msapplication-TileImage');
    } else if (prop === 'og:image' || prop === 'og:image:secure_url' || prop === 'twitter:image') {
      pushCandidate(content, 240, prop);
    }
  }

  const titleMatch = headSlice.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch ? decodeHtmlEntitiesMeta(titleMatch[1]) : '';
  const cleanPageTitle = rawTitle ? rawTitle.split(/\s[|\-–—]\s/)[0].trim() : '';

  const extractedName = appNameMeta || ogSiteName || cleanPageTitle || ogTitle || '';

  return { candidates, manifestHref, extractedName };
}

async function handleAppMetadata(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Phương thức không hợp lệ' });
  }

  const body = getJsonBody(req);
  const rawInputUrl = req.method === 'POST' ? body?.url : req.query?.url;
  const normalizedUrl = normalizeTargetUrl(String(rawInputUrl || ''));
  if (!normalizedUrl) {
    return res.status(400).json({
      ok: false,
      error: 'Đường dẫn không hợp lệ hoặc không được phép truy cập.',
    });
  }

  const targetParsed = new URL(normalizedUrl);
  const googleFaviconFallback = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(
    targetParsed.hostname
  )}&sz=128`;
  const originFaviconFallback = `${targetParsed.origin}/favicon.ico`;

  let finalUrl = normalizedUrl;
  let extractedName = '';
  const allCandidates: IconCandidate[] = [];
  let htmlFetched = false;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const resp = await fetch(normalizedUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    }).finally(() => clearTimeout(timer));

    if (resp.url) {
      const checkedFinal = normalizeTargetUrl(resp.url);
      if (checkedFinal) finalUrl = checkedFinal;
    }

    if (resp.ok) {
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/xhtml') || !contentType) {
        const html = (await resp.text()).slice(0, 600_000);
        htmlFetched = true;
        const parsed = extractAppMetadataFromHtml(html, finalUrl);
        extractedName = parsed.extractedName;
        allCandidates.push(...parsed.candidates);

        if (parsed.manifestHref) {
          try {
            const mController = new AbortController();
            const mTimer = setTimeout(() => mController.abort(), 3500);
            const mResp = await fetch(parsed.manifestHref, {
              signal: mController.signal,
              headers: { Accept: 'application/json,application/manifest+json,*/*' },
            }).finally(() => clearTimeout(mTimer));
            if (mResp.ok) {
              const manifestJson = (await mResp.json().catch(() => null)) as {
                short_name?: string;
                name?: string;
                icons?: Array<{ src?: string; sizes?: string }>;
              } | null;
              if (manifestJson) {
                if (!extractedName && (manifestJson.short_name || manifestJson.name)) {
                  extractedName = String(manifestJson.short_name || manifestJson.name).trim();
                }
                if (Array.isArray(manifestJson.icons)) {
                  for (const icon of manifestJson.icons) {
                    if (!icon?.src) continue;
                    const resolved = resolveUrlSafely(icon.src, parsed.manifestHref);
                    if (resolved) {
                      allCandidates.push({
                        url: resolved,
                        score: 480 + Math.min(parseSizeScore(icon.sizes), 512),
                        source: 'manifest',
                      });
                    }
                  }
                }
              }
            }
          } catch {
            // ignore manifest fetch errors
          }
        }
      }
    }
  } catch {
    // Fallback gracefully if site blocks bot or times out
  }

  const finalOrigin = new URL(finalUrl).origin;
  allCandidates.push({
    url: `${finalOrigin}/apple-touch-icon.png`,
    score: 120,
    source: 'origin-apple-touch-fallback',
  });
  allCandidates.push({
    url: originFaviconFallback,
    score: 90,
    source: 'origin-favicon',
  });
  allCandidates.push({
    url: googleFaviconFallback,
    score: 50,
    source: 'google-s2-favicon',
  });

  const sorted = [...allCandidates].sort((a, b) => b.score - a.score);
  const uniqueUrls: string[] = [];
  for (const item of sorted) {
    if (!uniqueUrls.includes(item.url)) {
      uniqueUrls.push(item.url);
    }
  }

  const htmlFoundUrls = sorted
    .filter(c => c.source !== 'origin-apple-touch-fallback' && c.source !== 'origin-favicon' && c.source !== 'google-s2-favicon')
    .map(c => c.url);

  const primaryLogo =
    htmlFoundUrls[0] ||
    (htmlFetched ? originFaviconFallback : googleFaviconFallback);

  const orderedCandidates = Array.from(
    new Set([primaryLogo, ...htmlFoundUrls, googleFaviconFallback, originFaviconFallback])
  ).slice(0, 6);

  return res.status(200).json({
    ok: true,
    url: finalUrl,
    name: extractedName || targetParsed.hostname.replace(/^www\./i, ''),
    logoUrl: primaryLogo,
    candidates: orderedCandidates,
    extractedFromHtml: htmlFoundUrls.length > 0,
  });
}

/* -------------------------------------------------------------------------- */
/* 2. Diagnostics                                                             */
/* -------------------------------------------------------------------------- */

async function handleDiagnostics(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const startTime = Date.now();
  const RSS_URL = 'https://suckhoedoisong.vn/y-te.rss';

  const rssStatus: {
    status: 'connected' | 'error';
    statusCode: number;
    responseTimeMs: number;
    error: string | null;
    itemsFound: number;
    source: string;
  } = {
    status: 'error',
    statusCode: 0,
    responseTimeMs: 0,
    error: null,
    itemsFound: 0,
    source: RSS_URL,
  };

  const rssStart = Date.now();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);

    const rssRes = await fetch(RSS_URL, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 (compatible; TramYTePortal/3.0)',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
    }).finally(() => {
      clearTimeout(timeout);
    });

    const elapsed = Date.now() - rssStart;
    rssStatus.statusCode = rssRes.status;
    rssStatus.responseTimeMs = elapsed;

    if (rssRes.ok) {
      const text = await rssRes.text();
      const count = (text.match(/<item>/g) || []).length;
      rssStatus.status = 'connected';
      rssStatus.itemsFound = count;
    } else {
      rssStatus.status = 'error';
      rssStatus.error = `HTTP ${rssRes.status}: ${rssRes.statusText}`;
    }
  } catch (err: any) {
    rssStatus.responseTimeMs = Date.now() - rssStart;
    rssStatus.status = 'error';
    rssStatus.error = err?.name === 'AbortError' ? 'Timeout sau 9 giây' : err?.message || 'Lỗi mạng';
  }

  const isVercel = Boolean(process.env.VERCEL);
  const vercelEnv = process.env.VERCEL_ENV || (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  const vercelRegion = process.env.VERCEL_REGION || 'local';
  const rawGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const hasGeminiKey = Boolean(rawGeminiKey && rawGeminiKey !== 'MY_GEMINI_API_KEY');

  let firebaseDiag = {
    projectId: '',
    databaseId: '',
    authDomain: '',
  };
  try {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    const candidatePaths = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(moduleDir, '..', 'firebase-applet-config.json'),
      path.resolve(moduleDir, '..', '..', 'firebase-applet-config.json'),
    ];
    const cfgPath = candidatePaths.find(p => fs.existsSync(p));
    if (cfgPath) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      firebaseDiag = {
        projectId: cfg.projectId || '',
        databaseId: cfg.firestoreDatabaseId || '',
        authDomain: cfg.authDomain || '',
      };
    }
  } catch {
    // ignore config read error
  }

  const totalResponseTimeMs = Date.now() - startTime;

  return res.status(200).json({
    status: rssStatus.status === 'connected' ? 'healthy' : 'warning',
    timestamp: new Date().toISOString(),
    totalResponseTimeMs,
    appVersion: 'v3.0.0 (Cập nhật: 2026-11-29 03:28)',
    platform: isVercel ? 'Vercel Serverless' : 'Node.js Express / AI Studio Dev',
    environment: vercelEnv,
    region: vercelRegion,
    nodeVersion: process.version,
    apiEndpoints: {
      healthNewsRss: '/api/health-news-rss',
      diagnostics: '/api/diagnostics',
      aiStatus: '/api/ai/status',
      aiSuggestNeeds: '/api/ai/suggest-needs',
      aiScanDocument: '/api/ai/scan-document',
      mapsResolve: '/api/maps/resolve-urls',
      facebookPreview: '/api/facebook-preview',
      pushSubscribe: '/api/push/subscribe',
    },
    services: {
      rssUpstream: rssStatus,
      geminiAi: {
        configured: hasGeminiKey,
        model: 'gemini-4-hydrogen',
      },
      firebase: {
        ...firebaseDiag,
        authAuthorizedDomainsNotice:
          'Để đăng nhập Google thành công trên Vercel / Tenten, tên miền tyt.slhd.id.vn và domain.vercel.app phải được thêm vào Firebase Console > Authentication > Settings > Authorized domains.',
      },
      tentenDomain: {
        productionHost: 'tyt.slhd.id.vn',
        cnameTarget: 'cname.vercel-dns.com.',
        rootDomainIp: '76.76.21.21',
      },
    },
  });
}

/* -------------------------------------------------------------------------- */
/* 3. Facebook Preview                                                        */
/* -------------------------------------------------------------------------- */

function decodeHtmlEntitiesFb(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractMetaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const pattern2 = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
    'i'
  );
  const m = html.match(pattern1) || html.match(pattern2);
  return m?.[1] ? decodeHtmlEntitiesFb(m[1].trim()) : '';
}

function extractAllMetaImages(html: string): string[] {
  const results: string[] = [];
  const regex =
    /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:url|og:image:secure_url|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:url|og:image:secure_url|twitter:image)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const raw = decodeHtmlEntitiesFb((match[1] || match[2] || '').trim());
    if (
      raw &&
      /^https?:\/\//i.test(raw) &&
      !raw.includes('static.xx.fbcdn.net/rsrc.php') &&
      !raw.includes('/images/fb_icon') &&
      !results.includes(raw)
    ) {
      results.push(raw);
    }
  }

  if (results.length === 0 && html) {
    const jsonImgRegex = /"(?:full_picture|image|uri)"\s*:\s*"((?:https?:\\\/\\\/|https?:\/\/)scontent[^"]+)"/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = jsonImgRegex.exec(html)) !== null && results.length < 4) {
      const unescaped = imgMatch[1]
        .replace(/\\\//g, '/')
        .replace(/\\u0025/gi, '%')
        .replace(/\\u0026/gi, '&')
        .replace(/&amp;/g, '&');
      if (
        /^https?:\/\//i.test(unescaped) &&
        !/[/_](?:s|p)(?:24|32|40|48|50|60|64|75|80)x(?:24|32|40|48|50|60|64|75|80)/i.test(unescaped) &&
        !results.includes(unescaped)
      ) {
        results.push(unescaped);
      }
    }
  }

  return results;
}

function extractJsonPostText(html: string): string {
  if (!html) return '';
  const patterns = [
    /"message"\s*:\s*\{\s*"text"\s*:\s*"((?:\\.|[^"\\]){15,4000})"/,
    /"comet_sections"[\s\S]{0,600}?"text"\s*:\s*"((?:\\.|[^"\\]){20,4000})"/,
  ];
  for (const pat of patterns) {
    const m = html.match(pat);
    if (m?.[1]) {
      try {
        const decoded = JSON.parse(`"${m[1]}"`);
        if (typeof decoded === 'string' && decoded.trim().length >= 15) {
          return decoded.trim();
        }
      } catch {
        // ignore JSON decode error
      }
    }
  }
  return '';
}

function deriveSuggestedPostTitle(content: string, authorOrPageName: string): string {
  let text = (content || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';

  text = text
    .replace(
      /^\s*(?:[\d.,]+\s*[KkMmBb]?\s*(?:views?|lượt xem|reactions?|cảm xúc|likes?|lượt thích|comments?|bình luận|shares?|lượt chia sẻ)\s*[·|•,-]*\s*){1,4}/i,
      ''
    )
    .trim();

  const cleanAuthor = (authorOrPageName || '').replace(/\s*\|\s*Facebook\s*$/i, '').trim();
  if (cleanAuthor && cleanAuthor.length >= 2) {
    const escaped = cleanAuthor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text
      .replace(new RegExp(`^${escaped}\\s*(?:[:\\-–—·|•]|đã đăng|shared|posted)?\\s*`, 'i'), '')
      .trim();
  }

  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[\s\-–—:|.,!?·•"'“”‘’()[\]]+/g, ' ')
      .trim();

  const normAuthor = normalize(cleanAuthor);
  if (!normalize(text) || (normAuthor && normalize(text) === normAuthor)) {
    return '';
  }

  const lines = text
    .split('\n')
    .map(l => l.trim())
    .filter(l => {
      if (!l) return false;
      if (normAuthor && normalize(l) === normAuthor) return false;
      const withoutTags = l
        .replace(/#[\p{L}\p{N}_-]+/gu, '')
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/[\s\-–—·•.,!?:;|/\\]+/g, '')
        .trim();
      return /[\p{L}\p{N}]{2}/u.test(withoutTags);
    });

  if (lines.length === 0) return '';

  let candidate = lines[0]
    .replace(/^[•\-–—*▶►✓✔👉🔥📢📣🚨⚠️✅📌⭐🩺💊🏥❤️💙💚💛💜🤍🖤✨🎉🎊]+\s*/u, '')
    .trim();

  if (candidate.length < 22 && lines.length > 1) {
    const second = lines[1]
      .replace(/^[•\-–—*▶►✓✔👉🔥📢📣🚨⚠️✅📌⭐🩺💊🏥❤️💙💚💛💜🤍🖤✨🎉🎊]+\s*/u, '')
      .trim();
    if (second) {
      candidate = /[:\-–—.!?]$/.test(candidate)
        ? `${candidate} ${second}`
        : `${candidate}: ${second}`;
    }
  }

  candidate = candidate.replace(/(?:\s+#[\p{L}\p{N}_-]+)+$/gu, '').replace(/\s+/g, ' ').trim();
  if (!candidate) return '';

  const maxLength = 95;
  if (candidate.length > maxLength) {
    const sentenceMatch = candidate.match(/^(.{20,105}?)[.!?…](?:\s|$)/);
    if (sentenceMatch?.[1] && sentenceMatch[1].trim().length <= maxLength) {
      return sentenceMatch[1].trim();
    }
    const sliced = candidate.slice(0, maxLength - 3);
    const lastSpace = sliced.lastIndexOf(' ');
    return `${(lastSpace >= 25 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
  }

  return candidate;
}

function extractFollowersAndLikes(html: string, desc: string): {
  followersText: string;
  likesText: string;
} {
  const combined = `${desc}\n${html.slice(0, 120000)}`;

  const textPatterns = [
    /(\d[\d.,]*\s*(?:[KkMmBb]|nghìn|ngàn|triệu)?)\s+(?:người đang theo dõi|người theo dõi)/i,
    /(\d[\d.,]*\s*[KkMmBb]?)\s+followers?/i,
  ];

  let followersText = '';
  for (const pat of textPatterns) {
    const m = combined.match(pat);
    if (m?.[1]) {
      const count = m[1].replace(/\s+/g, ' ').trim();
      followersText = `${count} người theo dõi`;
      break;
    }
  }

  if (!followersText) {
    const jsonCountMatch = html.match(
      /"(?:follower_count|followers_count|profile_followers_count)"\s*:\s*(\d+)/i
    );
    if (jsonCountMatch?.[1]) {
      const n = parseInt(jsonCountMatch[1], 10);
      if (!Number.isNaN(n) && n >= 0) {
        followersText = `${n.toLocaleString('vi-VN')} người theo dõi`;
      }
    }
  }

  let likesText = '';
  const likePatterns = [
    /(\d[\d.,]*\s*(?:[KkMmBb]|nghìn|ngàn|triệu)?)\s+(?:lượt thích)/i,
    /(\d[\d.,]*\s*[KkMmBb]?)\s+likes?/i,
  ];
  for (const pat of likePatterns) {
    const m = combined.match(pat);
    if (m?.[1]) {
      likesText = `${m[1].replace(/\s+/g, ' ').trim()} lượt thích`;
      break;
    }
  }

  return { followersText, likesText };
}

function detectKind(canonicalUrl: string, html: string, desc: string): 'post' | 'video' | 'page' | 'profile' {
  const lower = canonicalUrl.toLowerCase();
  if (
    lower.includes('/videos/') ||
    lower.includes('/watch') ||
    lower.includes('/reel/') ||
    lower.includes('/reels/') ||
    lower.includes('/share/v/') ||
    lower.includes('/share/r/') ||
    lower.includes('fb.watch')
  ) {
    return 'video';
  }
  if (
    lower.includes('/posts/') ||
    lower.includes('/permalink.php') ||
    lower.includes('/photo') ||
    lower.includes('/story.php') ||
    lower.includes('/share/') ||
    lower.includes('story_fbid=') ||
    lower.includes('fbid=') ||
    lower.includes('pfbid') ||
    lower.includes('/events/')
  ) {
    return 'post';
  }

  const iosUrl = extractMetaContent(html, 'al:ios:url').toLowerCase();
  const androidUrl = extractMetaContent(html, 'al:android:url').toLowerCase();
  if (iosUrl.includes('fb://page/') || androidUrl.includes('fb://page/')) {
    return 'page';
  }
  if (iosUrl.includes('fb://profile/') && !html.includes('"pageID"') && !/lượt thích|\blikes\b/i.test(desc)) {
    return 'profile';
  }
  if (lower.includes('/profile.php') || lower.includes('/people/')) {
    if (/lượt thích|talking about|người đang nói về điều này|"pageID"/i.test(html + ' ' + desc)) {
      return 'page';
    }
    return 'profile';
  }
  if (/lượt thích|talking about|người đang nói về điều này|"pageID"|"category_name"/i.test(html + ' ' + desc)) {
    return 'page';
  }

  try {
    const parsed = new URL(canonicalUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 1) {
      return 'page';
    }
  } catch {
    // ignore
  }

  return 'post';
}

async function fetchFacebookHtml(targetUrl: string, userAgent: string): Promise<{
  finalUrl: string;
  html: string;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const response = await fetch(targetUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });
    const finalUrl = response.url && /^https?:\/\//i.test(response.url) ? response.url : targetUrl;
    const html = response.ok ? await response.text() : '';
    return { finalUrl, html };
  } catch {
    return { finalUrl: targetUrl, html: '' };
  } finally {
    clearTimeout(timeout);
  }
}

async function handleFacebookPreview(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Chỉ chấp nhận phương thức POST' });
  }

  const body = getJsonBody(req);
  try {
    const rawUrl = String(body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Vui lòng cung cấp đường dẫn Facebook' });
    }

    const withProtocol = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(withProtocol);
    } catch {
      return res.status(400).json({ error: 'Đường dẫn không hợp lệ' });
    }

    const host = parsedUrl.hostname.toLowerCase();
    const isFbHost =
      host === 'facebook.com' ||
      host.endsWith('.facebook.com') ||
      host === 'fb.watch' ||
      host === 'fb.com' ||
      host.endsWith('.fb.com');

    if (!isFbHost) {
      return res.status(400).json({ error: 'Chỉ hỗ trợ đường dẫn từ Facebook' });
    }

    let { finalUrl, html } = await fetchFacebookHtml(
      parsedUrl.toString(),
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
    );

    const firstDesc =
      extractMetaContent(html, 'og:description') ||
      extractMetaContent(html, 'description') ||
      extractMetaContent(html, 'twitter:description');
    const firstImages = extractAllMetaImages(html);

    if (!html || (!firstDesc && firstImages.length === 0)) {
      const retry = await fetchFacebookHtml(
        parsedUrl.toString(),
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
      );
      if (retry.html) {
        html = retry.html;
        if (retry.finalUrl) {
          finalUrl = retry.finalUrl;
        }
      }
    }

    const ogUrl = extractMetaContent(html, 'og:url');
    const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
    const canonicalRaw = ogUrl || (canonicalMatch?.[1] ? decodeHtmlEntitiesFb(canonicalMatch[1]) : '') || finalUrl;

    let canonicalUrl = parsedUrl.toString();
    try {
      const u = new URL(canonicalRaw);
      if (
        u.hostname === 'm.facebook.com' ||
        u.hostname === 'mbasic.facebook.com' ||
        u.hostname === 'web.facebook.com' ||
        u.hostname === 'facebook.com'
      ) {
        u.hostname = 'www.facebook.com';
      }
      const badPaths = ['/login', '/checkpoint', '/unsupportedbrowser', '/sorry', '/home.php'];
      const isBadPath = u.pathname === '/' || badPaths.some(p => u.pathname.toLowerCase().startsWith(p));
      const inputHasStoryOrFbid =
        parsedUrl.searchParams.has('story_fbid') ||
        parsedUrl.searchParams.has('fbid') ||
        parsedUrl.searchParams.has('set');
      const resolvedLostQuery =
        inputHasStoryOrFbid &&
        !u.searchParams.has('story_fbid') &&
        !u.searchParams.has('fbid') &&
        !u.pathname.includes('/posts/') &&
        !u.pathname.includes('pfbid');

      if (u.pathname.startsWith('/login')) {
        const nextUrl = u.searchParams.get('next');
        if (nextUrl && /^https?:\/\//i.test(nextUrl)) {
          canonicalUrl = nextUrl;
        }
      } else if (!isBadPath && !resolvedLostQuery) {
        canonicalUrl = u.toString();
      }
    } catch {
      canonicalUrl = parsedUrl.toString();
    }

    const ogTitle = extractMetaContent(html, 'og:title');
    const titleTagMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const rawTitle = ogTitle || (titleTagMatch?.[1] ? decodeHtmlEntitiesFb(titleTagMatch[1].trim()) : '');
    const cleanTitle =
      rawTitle &&
      !/^(log in|đăng nhập|facebook|error|content not found)/i.test(rawTitle.trim())
        ? rawTitle.replace(/\s*\|\s*Facebook\s*$/i, '').trim()
        : '';

    const ogDesc =
      extractMetaContent(html, 'og:description') ||
      extractMetaContent(html, 'description') ||
      extractMetaContent(html, 'twitter:description') ||
      extractJsonPostText(html);
    const cleanDesc =
      ogDesc && !/^(log into facebook|đăng nhập facebook)/i.test(ogDesc.trim())
        ? ogDesc.trim()
        : '';

    const images = extractAllMetaImages(html);
    const { followersText, likesText } = extractFollowersAndLikes(html, cleanDesc);
    const detectedKind = detectKind(canonicalUrl, html, cleanDesc);
    const suggestedTitle = deriveSuggestedPostTitle(cleanDesc, cleanTitle);

    return res.status(200).json({
      success: true,
      inputUrl: parsedUrl.toString(),
      canonicalUrl,
      detectedKind,
      title: cleanTitle,
      displayName: cleanTitle,
      suggestedTitle,
      description: cleanDesc,
      followersText,
      likesText,
      images,
      isVideo: detectedKind === 'video',
      metadataAvailable: Boolean(cleanTitle || cleanDesc || images.length > 0 || followersText),
    });
  } catch (error: any) {
    return res.status(200).json({
      success: true,
      inputUrl: String(body?.url || ''),
      canonicalUrl: String(body?.url || ''),
      detectedKind: 'post',
      title: '',
      displayName: '',
      suggestedTitle: '',
      description: '',
      followersText: '',
      likesText: '',
      images: [],
      isVideo: false,
      metadataAvailable: false,
      error: error?.message || '',
    });
  }
}

/* -------------------------------------------------------------------------- */
/* 4. File Proxy                                                              */
/* -------------------------------------------------------------------------- */

const ALLOWED_FILE_HOSTS = new Set([
  'raw.githubusercontent.com',
  'github.com',
  'www.github.com',
  'gist.githubusercontent.com',
  'objects.githubusercontent.com',
  'codeload.github.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
]);

function inferMimeType(fileName: string, urlStr: string, fallbackType?: string | null): string {
  const combined = `${fileName} ${urlStr}`.toLowerCase();
  if (/\.pdf(\?|#|$)/i.test(combined)) return 'application/pdf';
  if (/\.png(\?|#|$)/i.test(combined)) return 'image/png';
  if (/\.jpe?g(\?|#|$)/i.test(combined)) return 'image/jpeg';
  if (/\.webp(\?|#|$)/i.test(combined)) return 'image/webp';
  if (/\.gif(\?|#|$)/i.test(combined)) return 'image/gif';
  if (/\.svg(\?|#|$)/i.test(combined)) return 'image/svg+xml';
  if (/\.docx(\?|#|$)/i.test(combined)) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (/\.doc(\?|#|$)/i.test(combined)) return 'application/msword';
  if (/\.xlsx(\?|#|$)/i.test(combined)) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (/\.xls(\?|#|$)/i.test(combined)) return 'application/vnd.ms-excel';
  if (/\.txt(\?|#|$)/i.test(combined)) return 'text/plain; charset=utf-8';
  const cleanFallback = (fallbackType || '').split(';')[0].trim().toLowerCase();
  if (cleanFallback && cleanFallback !== 'text/plain' && cleanFallback !== 'application/octet-stream') {
    return cleanFallback;
  }
  return 'application/octet-stream';
}

function normalizeUpstreamFileUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const blobMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/i
  );
  if (blobMatch) {
    return `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}/${blobMatch[4]}`;
  }
  return trimmed;
}

async function handleFileProxy(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Chỉ chấp nhận phương thức GET' });
  }

  const rawUrl = String(req.query?.url || '').trim();
  const requestedName = String(req.query?.name || '').trim();
  const forceDownload = req.query?.download === '1' || req.query?.download === 'true';

  if (!rawUrl) {
    return res.status(400).json({ error: 'Thiếu tham số url' });
  }

  const normalizedUrl = normalizeUpstreamFileUrl(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return res.status(400).json({ error: 'Đường dẫn tệp không hợp lệ' });
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return res.status(400).json({ error: 'Chỉ hỗ trợ giao thức HTTP/HTTPS' });
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_FILE_HOSTS.has(host)) {
    return res.status(403).json({ error: 'Tên miền nguồn tệp không nằm trong danh sách cho phép' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const upstream = await fetch(parsed.toString(), {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'TramYTePortal-FileProxy/1.0',
      },
    });

    if (!upstream.ok) {
      return res.status(upstream.status).json({
        error: `Không thể tải tệp từ nguồn lưu trữ (HTTP ${upstream.status})`,
      });
    }

    const arrayBuf = await upstream.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const fallbackName = requestedName || parsed.pathname.split('/').pop() || 'van-ban';
    const safeFileName = fallbackName.replace(/[\r\n"]/g, '_');
    const contentType = inferMimeType(safeFileName, parsed.toString(), upstream.headers.get('content-type'));

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(safeFileName)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).send(buffer);
  } catch (err: any) {
    const isTimeout = err?.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? 'Hết thời gian kết nối tới máy chủ lưu trữ tệp'
        : err?.message || 'Lỗi proxy tải tệp văn bản',
    });
  } finally {
    clearTimeout(timeout);
  }
}

/* -------------------------------------------------------------------------- */
/* 5. Health News RSS                                                         */
/* -------------------------------------------------------------------------- */

async function handleHealthNewsRss(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Chỉ chấp nhận phương thức GET' });
  }

  const RSS_URL = 'https://suckhoedoisong.vn/y-te.rss';
  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);

    const response = await fetch(RSS_URL, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 (compatible; TramYTePortal/3.0)',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
        'Cache-Control': 'no-cache',
      },
    }).finally(() => {
      clearTimeout(timeout);
    });

    const elapsedMs = Date.now() - startTime;

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        source: RSS_URL,
        statusCode: response.status,
        statusText: response.statusText,
        elapsedMs,
        error: `Nguồn RSS trả về mã HTTP ${response.status} (${response.statusText})`,
        items: [],
      });
    }

    const xmlText = await response.text();
    if (!xmlText || (!xmlText.includes('<rss') && !xmlText.includes('<channel'))) {
      return res.status(502).json({
        success: false,
        source: RSS_URL,
        statusCode: 502,
        elapsedMs,
        error: 'Dữ liệu nhận được từ máy chủ nguồn không phải XML RSS hợp lệ',
        items: [],
      });
    }

    const stripCdata = (raw: string) =>
      raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();

    const decodeHtml = (raw: string) =>
      raw
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/&#(\d+);/g, (_match, dec) => String.fromCharCode(dec));

    const lastBuildMatch = xmlText.match(/<lastBuildDate>([\s\S]*?)<\/lastBuildDate>/);
    const lastBuildDate = lastBuildMatch ? stripCdata(lastBuildMatch[1]) : '';

    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    const items: Array<{
      id: string;
      title: string;
      summary: string;
      imageUrl: string;
      sourceName: string;
      sourceUrl: string;
      publishedAt: string;
      publishedDisplay: string;
      category: string;
    }> = [];

    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xmlText)) !== null && items.length < 30) {
      const itemContent = match[1];
      const titleMatch = itemContent.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = itemContent.match(/<link>([\s\S]*?)<\/link>/);
      const pubDateMatch = itemContent.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const descMatch = itemContent.match(/<description>([\s\S]*?)<\/description>/);
      const enclosureMatch = itemContent.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
      const mediaMatch = itemContent.match(/<media:content[^>]+url=["']([^"']+)["']/i);

      const rawDesc = descMatch ? stripCdata(descMatch[1]) : '';
      const imgInDescMatch = rawDesc.match(/<img[^>]+src=["']([^"']+)["']/i);
      const imageUrl =
        (enclosureMatch && enclosureMatch[1]) ||
        (mediaMatch && mediaMatch[1]) ||
        (imgInDescMatch && imgInDescMatch[1]) ||
        '';

      const cleanDesc = decodeHtml(rawDesc.replace(/<[^>]*>?/gm, ' '))
        .replace(/\s+/g, ' ')
        .trim();

      const title = titleMatch
        ? decodeHtml(stripCdata(titleMatch[1])).replace(/\s+/g, ' ').trim()
        : 'Tin y tế';

      const sourceUrl = linkMatch
        ? stripCdata(linkMatch[1])
        : 'https://suckhoedoisong.vn/y-te.htm';

      const parsedDate = pubDateMatch ? new Date(pubDateMatch[1].trim()) : new Date();
      const isValidDate = !Number.isNaN(parsedDate.getTime());
      const publishedAt = isValidDate
        ? parsedDate.toISOString().split('T')[0]
        : new Date().toISOString().split('T')[0];

      const publishedDisplay = isValidDate
        ? parsedDate.toLocaleString('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : publishedAt;

      const summary =
        cleanDesc.length > 220 ? `${cleanDesc.slice(0, 217).trim()}...` : cleanDesc;

      items.push({
        id: `rss_${items.length + 1}`,
        title,
        summary,
        imageUrl: imageUrl.trim(),
        sourceName: 'Báo Sức Khỏe & Đời Sống',
        sourceUrl,
        publishedAt,
        publishedDisplay,
        category: 'Y Tế',
      });
    }

    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');

    return res.status(200).json({
      success: true,
      source: RSS_URL,
      statusCode: 200,
      elapsedMs,
      itemCount: items.length,
      lastBuildDate,
      fetchedAt: new Date().toISOString(),
      items,
    });
  } catch (error: any) {
    const elapsedMs = Date.now() - startTime;
    const isTimeout = error?.name === 'AbortError';

    return res.status(504).json({
      success: false,
      source: RSS_URL,
      statusCode: isTimeout ? 504 : 500,
      elapsedMs,
      error: isTimeout
        ? 'Quá thời gian kết nối (Timeout 9s) tới nguồn RSS Báo Sức Khỏe & Đời Sống'
        : error?.message || 'Lỗi kết nối máy chủ RSS',
      items: [],
    });
  }
}

/* -------------------------------------------------------------------------- */
/* 6. Image Proxy                                                             */
/* -------------------------------------------------------------------------- */

const MAX_REDIRECTS = 4;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10000;

const BLOCKED_IMAGE_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(ip.slice('::ffff:'.length));
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true;
    }
    if (ip.startsWith('ff')) return true;
    return false;
  }
  return true;
}

function isBlockedHostSyntax(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    BLOCKED_IMAGE_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain')
  ) {
    return true;
  }
  if (net.isIP(host) !== 0) {
    return isPrivateOrReservedIp(host);
  }
  return false;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ liên kết HTTP/HTTPS');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Không hỗ trợ liên kết chứa thông tin đăng nhập');
  }
  if (isBlockedHostSyntax(parsed.hostname)) {
    throw new Error('Tên miền hoặc địa chỉ IP không được phép truy cập');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) === 0) {
    const records = await dns.promises.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      throw new Error('Không phân giải được tên miền nguồn ảnh');
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('Địa chỉ đích nằm trong mạng nội bộ không được phép truy cập');
      }
    }
  }
  return parsed;
}

function normalizePastedImageUrl(rawUrl: string): string {
  let trimmed = rawUrl.trim().replace(/^["'<]+|[">']+$/g, '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('//')) {
    trimmed = `https:${trimmed}`;
  }

  const ghMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+?)(?:\?.*)?$/i
  );
  if (ghMatch) {
    return `https://raw.githubusercontent.com/${ghMatch[1]}/${ghMatch[2]}/${ghMatch[3]}/${ghMatch[4]}`;
  }

  const driveFileMatch = trimmed.match(
    /^https?:\/\/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i
  );
  if (driveFileMatch) {
    return `https://lh3.googleusercontent.com/d/${driveFileMatch[1]}`;
  }
  const driveQueryMatch = trimmed.match(
    /^https?:\/\/(?:drive\.google\.com|drive\.usercontent\.google\.com)\/(?:open|uc|thumbnail|download)\?(?:.*&)?id=([a-zA-Z0-9_-]+)/i
  );
  if (driveQueryMatch) {
    return `https://lh3.googleusercontent.com/d/${driveQueryMatch[1]}`;
  }

  return trimmed;
}

function sniffImageMimeType(buf: Buffer, fallbackType: string, urlStr: string): string | null {
  const cleanType = (fallbackType || '').split(';')[0].trim().toLowerCase();
  if (
    cleanType === 'image/jpeg' ||
    cleanType === 'image/jpg' ||
    cleanType === 'image/png' ||
    cleanType === 'image/webp' ||
    cleanType === 'image/gif' ||
    cleanType === 'image/avif' ||
    cleanType === 'image/bmp' ||
    cleanType === 'image/x-icon' ||
    cleanType === 'image/vnd.microsoft.icon' ||
    cleanType === 'image/svg+xml'
  ) {
    return cleanType === 'image/jpg' ? 'image/jpeg' : cleanType;
  }

  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.length >= 6 && buf.slice(0, 6).toString('ascii').startsWith('GIF8')) {
    return 'image/gif';
  }
  if (
    buf.length >= 12 &&
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return 'image/bmp';
  }
  if (cleanType === 'application/octet-stream' || cleanType === 'binary/octet-stream') {
    if (/\.jpe?g(\?|#|$)/i.test(urlStr)) return 'image/jpeg';
    if (/\.png(\?|#|$)/i.test(urlStr)) return 'image/png';
    if (/\.webp(\?|#|$)/i.test(urlStr)) return 'image/webp';
    if (/\.gif(\?|#|$)/i.test(urlStr)) return 'image/gif';
  }
  return null;
}

function extractOgImageFromHtml(html: string, baseUrl: string): string | null {
  const head = html.slice(0, 180_000);
  const patterns = [
    /<meta[^>]+(?:property|name)=["'](?:og:image:secure_url|og:image|og:image:url|twitter:image|twitter:image:src)["'][^>]+content=["']([^"']+)["'][^>]*>/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image:secure_url|og:image|og:image:url|twitter:image|twitter:image:src)["'][^>]*>/i,
  ];
  for (const pat of patterns) {
    const m = head.match(pat);
    if (m?.[1]) {
      const raw = m[1]
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .trim();
      try {
        const resolved = new URL(raw, baseUrl);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          return resolved.toString();
        }
      } catch {
        // ignore invalid og:image
      }
    }
  }
  return null;
}

async function fetchPublicResource(startUrl: string): Promise<{
  response: Response;
  finalUrl: string;
}> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await assertPublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const resp = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) {
          throw new Error(`Chuyển hướng không hợp lệ (HTTP ${resp.status})`);
        }
        currentUrl = new URL(location, validated.toString()).toString();
        continue;
      }
      return { response: resp, finalUrl: validated.toString() };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Quá nhiều lần chuyển hướng khi tải ảnh');
}

async function readLimitedBuffer(resp: Response): Promise<Buffer> {
  const lenHeader = Number(resp.headers.get('content-length') || 0);
  if (Number.isFinite(lenHeader) && lenHeader > MAX_IMAGE_BYTES) {
    throw new Error('Kích thước ảnh vượt quá giới hạn 6MB');
  }
  const reader = resp.body?.getReader();
  if (!reader) {
    const ab = await resp.arrayBuffer();
    if (ab.byteLength > MAX_IMAGE_BYTES) {
      throw new Error('Kích thước ảnh vượt quá giới hạn 6MB');
    }
    return Buffer.from(ab);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        throw new Error('Kích thước ảnh vượt quá giới hạn 6MB');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map(c => Buffer.from(c)));
}

async function handleImageProxy(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Chỉ chấp nhận phương thức GET' });
  }

  const rawUrl = String(req.query?.url || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ error: 'Thiếu tham số url' });
  }

  const normalizedUrl = normalizePastedImageUrl(rawUrl);
  if (!normalizedUrl) {
    return res.status(400).json({ error: 'Đường dẫn ảnh không hợp lệ' });
  }

  try {
    let { response, finalUrl } = await fetchPublicResource(normalizedUrl);
    if (!response.ok) {
      return res.status(response.status).json({
        error: `Máy chủ nguồn ảnh phản hồi lỗi HTTP ${response.status}`,
      });
    }

    let contentType = (response.headers.get('content-type') || '').toLowerCase();
    let buffer = await readLimitedBuffer(response);
    let imageMime = sniffImageMimeType(buffer, contentType, finalUrl);

    if (!imageMime && (contentType.includes('text/html') || contentType.includes('application/xhtml'))) {
      const htmlText = buffer.toString('utf-8');
      const ogImgUrl = extractOgImageFromHtml(htmlText, finalUrl);
      if (ogImgUrl) {
        const ogRes = await fetchPublicResource(normalizePastedImageUrl(ogImgUrl));
        if (ogRes.response.ok) {
          contentType = (ogRes.response.headers.get('content-type') || '').toLowerCase();
          buffer = await readLimitedBuffer(ogRes.response);
          finalUrl = ogRes.finalUrl;
          imageMime = sniffImageMimeType(buffer, contentType, finalUrl);
        }
      }
    }

    if (!imageMime) {
      return res.status(415).json({
        error: 'Liên kết không trả về dữ liệu hình ảnh hợp lệ',
      });
    }

    res.setHeader('Content-Type', imageMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (imageMime === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.status(200).send(buffer);
  } catch (err: any) {
    const isTimeout = err?.name === 'AbortError';
    const message = isTimeout
      ? 'Hết thời gian kết nối tới máy chủ nguồn ảnh'
      : err?.message || 'Không thể tải ảnh từ URL này';
    const status = isTimeout
      ? 504
      : /không được phép|không hỗ trợ|không hợp lệ/i.test(message)
      ? 400
      : /giới hạn/i.test(message)
      ? 413
      : 502;
    return res.status(status).json({ error: message });
  }
}

export default async function handler(req: any, res: any) {
  const action = resolveAction(req);
  if (action === 'app-metadata') {
    return handleAppMetadata(req, res);
  }
  if (action === 'diagnostics') {
    return handleDiagnostics(req, res);
  }
  if (action === 'facebook-preview') {
    return handleFacebookPreview(req, res);
  }
  if (action === 'file-proxy') {
    return handleFileProxy(req, res);
  }
  if (action === 'health-news-rss') {
    return handleHealthNewsRss(req, res);
  }
  if (action === 'image-proxy') {
    return handleImageProxy(req, res);
  }
  return res.status(404).json({ ok: false, error: 'Endpoint Tools không tồn tại.' });
}
