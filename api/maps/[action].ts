function resolveAction(req: any): string {
  const raw = req.query?.action;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase();
  if (Array.isArray(raw) && raw[0]) return String(raw[0]).trim().toLowerCase();
  try {
    const pathname = new URL(req.url || '', 'http://localhost').pathname;
    const parts = pathname.split('/').filter(Boolean);
    const mapsIdx = parts.indexOf('maps');
    if (mapsIdx >= 0) {
      return parts.slice(mapsIdx + 1).join('/').toLowerCase();
    }
    return (parts[parts.length - 1] || '').toLowerCase();
  } catch {
    return '';
  }
}

async function handleMapsResolveUrls(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Chỉ chấp nhận phương thức POST' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const rawUrls: unknown = body?.urls;
    if (!Array.isArray(rawUrls)) {
      return res.status(400).json({ error: 'Mảng urls là bắt buộc' });
    }

    const urls = rawUrls
      .slice(0, 100)
      .map(u => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean);

    const parseCoordsFromUrl = (urlStr: string): { lat: number; lng: number } | null => {
      let m = urlStr.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (!m) m = urlStr.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
      if (!m) m = urlStr.match(/[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
      if (!m) return null;
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
      return { lat, lng };
    };

    const resolveSingle = async (inputUrl: string) => {
      const direct = parseCoordsFromUrl(inputUrl);
      if (direct) {
        return { inputUrl, resolvedUrl: inputUrl, lat: direct.lat, lng: direct.lng };
      }
      try {
        const parsed = new URL(inputUrl);
        const allowedHost =
          parsed.hostname === 'maps.app.goo.gl' ||
          parsed.hostname === 'goo.gl' ||
          parsed.hostname.endsWith('.google.com') ||
          parsed.hostname === 'google.com';
        if (!allowedHost) {
          return { inputUrl, resolvedUrl: inputUrl, lat: null, lng: null };
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        try {
          const resp = await fetch(inputUrl, {
            redirect: 'follow',
            signal: controller.signal,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 (compatible; TramYTePortal/3.0)',
            },
          });
          const finalUrl = resp.url || inputUrl;
          const coords = parseCoordsFromUrl(finalUrl);
          return {
            inputUrl,
            resolvedUrl: finalUrl,
            lat: coords?.lat ?? null,
            lng: coords?.lng ?? null,
          };
        } finally {
          clearTimeout(timer);
        }
      } catch {
        return { inputUrl, resolvedUrl: inputUrl, lat: null, lng: null };
      }
    };

    const results: Array<{
      inputUrl: string;
      resolvedUrl: string;
      lat: number | null;
      lng: number | null;
    }> = [];
    const BATCH_SIZE = 8;
    for (let i = 0; i < urls.length; i += BATCH_SIZE) {
      const chunk = urls.slice(i, i + BATCH_SIZE);
      const settled = await Promise.all(chunk.map(resolveSingle));
      results.push(...settled);
    }

    return res.status(200).json({ results });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Lỗi xử lý đường dẫn bản đồ' });
  }
}

async function handleMapsReverseGeocode(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Chỉ chấp nhận GET hoặc POST' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const rawLat = req.method === 'GET' ? req.query?.lat : body?.lat;
  const rawLng = req.method === 'GET' ? req.query?.lng : body?.lng;

  const lat = Number(rawLat);
  const lng = Number(rawLng);

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Tọa độ lat/lng không hợp lệ.' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        String(lat)
      )}&lon=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1&accept-language=vi`;

      const nominatimRes = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'TramYTePortal/3.0 (epidemic-map-reverse-geocode)',
          'Accept-Language': 'vi,en;q=0.8',
          Accept: 'application/json',
        },
      });

      if (nominatimRes.ok) {
        const data: any = await nominatimRes.json();
        const addr: Record<string, string> = (data && typeof data.address === 'object' && data.address) || {};

        const streetParts = [
          addr.house_number,
          addr.road || addr.pedestrian || addr.footway || addr.residential || addr.path,
        ].filter(Boolean);

        const localityDetail =
          addr.hamlet ||
          addr.neighbourhood ||
          addr.quarter ||
          addr.city_block ||
          addr.residential ||
          '';

        const specificParts: string[] = [];
        if (streetParts.length > 0) {
          specificParts.push(streetParts.join(' '));
        }
        if (localityDetail && !specificParts.join(' ').toLowerCase().includes(String(localityDetail).toLowerCase())) {
          specificParts.push(String(localityDetail));
        }

        const wardCandidate =
          addr.quarter ||
          addr.suburb ||
          addr.village ||
          addr.town ||
          addr.municipality ||
          addr.city_district ||
          addr.county ||
          '';

        const provinceCandidate =
          addr.city ||
          addr.state ||
          addr.province ||
          addr.region ||
          '';

        return res.status(200).json({
          ok: true,
          provider: 'nominatim',
          lat,
          lng,
          displayName: String(data?.display_name || ''),
          specificAddress: specificParts.join(', '),
          wardCandidate: String(wardCandidate || ''),
          provinceCandidate: String(provinceCandidate || ''),
          rawAddress: addr,
        });
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall through to BigDataCloud fallback
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        String(lat)
      )}&longitude=${encodeURIComponent(String(lng))}&localityLanguage=vi`;
      const bdcRes = await fetch(bdcUrl, { signal: controller.signal });
      if (bdcRes.ok) {
        const data: any = await bdcRes.json();
        const adminList: Array<{ name?: string; adminLevel?: number }> = Array.isArray(
          data?.localityInfo?.administrative
        )
          ? data.localityInfo.administrative
          : [];
        const sortedAdmin = [...adminList].sort((a, b) => (b.adminLevel || 0) - (a.adminLevel || 0));
        const wardCandidate = data?.locality || sortedAdmin[0]?.name || '';
        const provinceCandidate = data?.principalSubdivision || data?.city || '';
        const displayName = [wardCandidate, data?.city, provinceCandidate, data?.countryName]
          .filter(Boolean)
          .join(', ');

        return res.status(200).json({
          ok: true,
          provider: 'bigdatacloud',
          lat,
          lng,
          displayName,
          specificAddress: String(data?.locality || ''),
          wardCandidate: String(wardCandidate || ''),
          provinceCandidate: String(provinceCandidate || ''),
          rawAddress: data || {},
        });
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Ignore and return graceful error
  }

  return res.status(502).json({
    ok: false,
    error: 'Không thể lấy địa chỉ tự động từ tọa độ GPS. Vui lòng nhập địa chỉ thủ công.',
  });
}

export default async function handler(req: any, res: any) {
  const action = resolveAction(req);
  if (action === 'resolve-urls') {
    return handleMapsResolveUrls(req, res);
  }
  if (action === 'reverse-geocode') {
    return handleMapsReverseGeocode(req, res);
  }
  return res.status(404).json({ ok: false, error: 'Endpoint Maps không tồn tại.' });
}
