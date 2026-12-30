import { PepperSource } from '../sources/pepper.ts';
import { adaptAppPost } from '../app-post.ts';

export const PEPPER_DISCUSSION_URL =
  'https://www.pepper.ru/discussions/spisok-vsex-klonov-prilozenii-dostupnyx-v-app-store-357097';

export const sanctionedPepper = new PepperSource(PEPPER_DISCUSSION_URL).with(adaptAppPost);
