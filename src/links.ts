/** Outward links. An empty URL means "not set up yet": nothing is rendered for it. */
export const feedbackUrl: string =
  'https://docs.google.com/forms/d/e/1FAIpQLSfSke22_97N-9l4UfJRNcyB1Cb7ovkg0JFD7k2ChjwsDyG0gA/viewform';
export const affiliateUrl: string = '';
export const affiliateLabel = '格ゲー用コントローラーを楽天で見る';

/** The affiliate link to show, if any: it leads nowhere while offline. */
export const prLink = (url: string, online: boolean): string | null => (url !== '' && online ? url : null);
