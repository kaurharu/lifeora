/** The approved Lifeora colours. White text appears only on Royal Lavender, so every pair keeps readable contrast. */
export const C = { accent: '#6558C9', lilac: '#A99BEF', mint: '#75C9BB', gold: '#F1C98B', pink: '#F2A9B8', bg: '#F7F6FC', white: '#FFFFFF', ink: '#25243A', muted: '#5E5C75', line: '#E4E1F3', tint: '#ECE9FB', edge: '#8582A0', track: '#E9E6F8', done: '#EDF8F6', bad: '#FBE6EA' } as const;
export const shadow = { boxShadow: '0px 2px 10px rgba(37, 36, 58, 0.06)' } as const;
export const font = (w: 400 | 600 | 700, hi: boolean) => (hi ? { 400: 'Deva400', 600: 'Deva600', 700: 'Deva700' } : { 400: 'Jakarta400', 600: 'Jakarta600', 700: 'Jakarta700' })[w];
