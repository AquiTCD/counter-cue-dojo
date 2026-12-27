/** Outward links. An empty URL means "not set up yet": nothing is rendered for it. */
export const feedbackUrl: string =
  'https://docs.google.com/forms/d/e/1FAIpQLSfSke22_97N-9l4UfJRNcyB1Cb7ovkg0JFD7k2ChjwsDyG0gA/viewform';
export const affiliateUrl: string =
  'https://hb.afl.rakuten.co.jp/hgc/5b8c5e54.8e15bc6e.14dcf51b.4fd27d7b/?pc=https%3A%2F%2Fwww.rakuten.co.jp%2Fattasa%2F&link_type=text&ut=eyJwYWdlIjoic2hvcCIsInR5cGUiOiJ0ZXh0IiwiY29sIjoxLCJjYXQiOjEsImJhbiI6MTI5MTE1MSwiYW1wIjpmYWxzZX0%3D';
// The link text is the one Rakuten issued, naming the destination. Vary the lead-in beside it instead.
export const affiliateLabel = 'Attasa 楽天市場店';
export const affiliateLeads = ['アケコンのパーツなら', 'ボタン交換するなら', 'レバーを替えるなら', 'アケコンを整えるなら'] as const;
export const pickLead = (rng: () => number): string => affiliateLeads[Math.floor(rng() * affiliateLeads.length)]!;

/** The affiliate link to show, if any: it leads nowhere while offline. */
export const prLink = (url: string, online: boolean): string | null => (url !== '' && online ? url : null);
