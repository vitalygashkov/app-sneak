import { describe, expect, it } from 'vitest';
import { getAppId, isAppLink, toShortLink } from '../src/app-link.js';

describe('app-link', () => {
  it('extracts numeric ID from App Store URLs even when slug starts with id', () => {
    expect(getAppId('https://apps.apple.com/app/id6838293256')).toBe('6838293256');
    expect(getAppId('https://apps.apple.com/ru/app/idea-notes/id6755696667?l=ru')).toBe('6755696667');
    expect(getAppId('https://apps.apple.com/kz/app/testflight/id899247664?l=ru')).toBe('899247664');
  });

  it('extracts join code from TestFlight links', () => {
    expect(getAppId('https://testflight.apple.com/join/IviU4Oqh')).toBe('IviU4Oqh');
    expect(getAppId('https://testflight.apple.com/')).toBeUndefined();
  });

  it('shortens links to the bare app ID', () => {
    expect(toShortLink('https://apps.apple.com/us/app/watchflow/id6836822446?l=ru')).toBe(
      'https://apps.apple.com/app/id6836822446',
    );
    expect(toShortLink('https://testflight.apple.com/join/IviU4Oqh?x=1')).toBe('https://testflight.apple.com/join/IviU4Oqh');
  });

  it('validates real HTTP(S) app links and excludes non-app or TestFlight client URLs', () => {
    expect(isAppLink('https://apps.apple.com/ru/app/spotluma/id6755181069')).toBe(true);
    expect(isAppLink('https://testflight.apple.com/join/IviU4Oqh')).toBe(true);
    expect(isAppLink('https://apps.apple.com/kz/app/testflight/id899247664?l=ru')).toBe(false);
    expect(isAppLink('https://apps.apple.com/ru/developer/example/id123456')).toBe(false);
    expect(isAppLink('ftp://apps.apple.com/app/id123456')).toBe(false);
    expect(isAppLink('itms-apps://apps.apple.com/ru/app/id123456')).toBe(false);
    expect(isAppLink('https://www.sberbank.ru/help/business')).toBe(false);
    expect(isAppLink('not-a-url')).toBe(false);
  });
});
