const TESTFLIGHT_APP_ID = '899247664';
const APP_STORE_ID_PATTERN = /^id(\d+)$/;

export const hasAppLink = (text: string) => text.includes('apps.apple.com/') || text.includes('testflight.apple.com/');

const parseHttpUrl = (link: string) => {
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url;
  } catch {
    return null;
  }
};

const extractAppId = (url: URL) => {
  const segments = url.pathname.split('/');
  if (url.hostname === 'testflight.apple.com') {
    if (segments[1] !== 'join') return undefined;
    return segments[2] || undefined;
  }

  if (url.hostname === 'apps.apple.com') {
    for (const segment of segments) {
      const match = APP_STORE_ID_PATTERN.exec(segment);
      if (match) return match[1];
    }
  }

  return undefined;
};

export const getAppId = (link: string) => {
  const url = parseHttpUrl(link);
  if (!url) return undefined;
  return extractAppId(url);
};

export const isAppLink = (link: string) => {
  const url = parseHttpUrl(link);
  if (!url) return false;

  const appId = extractAppId(url);
  if (!appId) return false;

  if (url.hostname === 'testflight.apple.com') {
    return true;
  }

  if (url.hostname === 'apps.apple.com') {
    return url.pathname.includes('/app/') && appId !== TESTFLIGHT_APP_ID;
  }

  return false;
};

/** Shortest link to the same app: no region, name or query. Expects a link accepted by `isAppLink`. */
export const toShortLink = (link: string) => {
  const id = getAppId(link);
  return new URL(link).hostname === 'testflight.apple.com'
    ? `https://testflight.apple.com/join/${id}`
    : `https://apps.apple.com/app/id${id}`;
};
