export const GAME_NAME = 'Desi Dhandha — Chaos Edition';
export const GAME_VERSION = '0.1.0';
export const GAME_DESCRIPTION =
  'Indian cities, Hinglish cards and chai-fuelled chaos. Buy sets, build havelis, dodge Income Tax and bankrupt your friends.';

export const AUTHOR_NAME = 'Priyam';

export const AUTHOR_LINKS = [
  { label: 'Instagram', url: 'https://www.instagram.com/priyam_7.exe/' },
  { label: 'GitHub', url: 'https://github.com/priyam1234-spec' },
] as const;

export type AuthorLink = (typeof AUTHOR_LINKS)[number];

export const AUTHOR_PROFILE_URL: string = AUTHOR_LINKS[0].url;

export interface ThirdPartyCredit {
  name: string;
  detail: string;
  license: string;
}

export const THIRD_PARTY_CREDITS: readonly ThirdPartyCredit[] = [
  { name: 'React', detail: '18.3.1', license: 'MIT' },
  { name: 'React DOM', detail: '18.3.1', license: 'MIT' },
  { name: 'three.js', detail: '0.170.0', license: 'MIT' },
  { name: '@react-three/fiber', detail: '^8.18.0', license: 'MIT' },
  { name: '@react-three/drei', detail: '^9.122.0', license: 'MIT' },
  { name: 'Socket.IO', detail: 'socket.io & socket.io-client ^4.7.5', license: 'MIT' },
  { name: 'Baloo 2', detail: 'Google Fonts', license: 'SIL Open Font License 1.1' },
  { name: 'Yatra One', detail: '@fontsource/yatra-one ^5.3.1', license: 'SIL Open Font License 1.1' },
  // TODO: confirm source — pay.mp3 and UPI_CHIME.mp3 provenance/license is unknown; no source is recorded in the
  // repo or git history (UPI_CHIME.mp3's ID3 comment only mentions the Clipchamp video editor). Confirm or replace
  // these files before redistributing; do not claim a license for them until then.
  { name: 'pay.mp3', detail: 'Sound effect', license: 'Bundled sound effect' },
  { name: 'UPI_CHIME.mp3', detail: 'Sound effect', license: 'Bundled sound effect' },
  {
    name: 'Icons',
    detail: 'Emoji glyphs, inline SVG icons and favicon.svg',
    license: 'Emoji renderings vary by platform',
  },
];
